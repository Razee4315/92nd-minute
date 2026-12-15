#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import {
	compareBuildToolsVersions,
	findBuildTool,
	inspectElf,
	parseAapt2Badging,
	parseApksignerOutput,
	parseArgs,
	validateApksignerResult,
	validateManifest,
	validateZipalignResult,
	verifyApk,
	verifyApkArchive,
	withZipArchive,
} from "./verify-android.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const VERIFY_SCRIPT = join(HERE, "verify-android.mjs");
const TEMP_ROOT = mkdtempSync(join(tmpdir(), "minute92-verify-android-"));

after(() => {
	rmSync(TEMP_ROOT, { recursive: true, force: true });
});

const silentLog = { ok() {}, info() {}, warn() {} };

/**
 * Build a minimal synthetic ELF32 or ELF64 shared object (ET_DYN).
 */
function buildSyntheticElf({
	is64 = true,
	littleEndian = true,
	type = 3,
	machine = is64 ? 183 : 40,
	segments = [
		{ type: 1, offset: 0n, vaddr: 0n, align: is64 ? 16384n : 4096n },
	],
} = {}) {
	const ehdrSize = is64 ? 64 : 52;
	const phentsize = is64 ? 56 : 32;
	const totalSize = ehdrSize + segments.length * phentsize;
	const buf = Buffer.alloc(totalSize);
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

	// ELF magic + e_ident
	view.setUint32(0, 0x7f454c46, false);
	buf[4] = is64 ? 2 : 1;
	buf[5] = littleEndian ? 1 : 2;
	buf[6] = 1; // EV_CURRENT

	view.setUint16(0x10, type, littleEndian);
	view.setUint16(0x12, machine, littleEndian);
	view.setUint32(0x14, 1, littleEndian); // e_version

	if (is64) {
		view.setBigUint64(0x20, BigInt(ehdrSize), littleEndian); // e_phoff
		view.setUint16(0x34, ehdrSize, littleEndian); // e_ehsize
		view.setUint16(0x36, phentsize, littleEndian); // e_phentsize
		view.setUint16(0x38, segments.length, littleEndian); // e_phnum
	} else {
		view.setUint32(0x1c, ehdrSize, littleEndian); // e_phoff
		view.setUint16(0x28, ehdrSize, littleEndian); // e_ehsize
		view.setUint16(0x2a, phentsize, littleEndian); // e_phentsize
		view.setUint16(0x2c, segments.length, littleEndian); // e_phnum
	}

	segments.forEach((seg, index) => {
		const at = ehdrSize + index * phentsize;
		view.setUint32(at, seg.type ?? 1, littleEndian);
		if (is64) {
			view.setUint32(at + 0x04, 5, littleEndian); // p_flags (PF_R | PF_X)
			view.setBigUint64(at + 0x08, BigInt(seg.offset ?? 0n), littleEndian);
			view.setBigUint64(at + 0x10, BigInt(seg.vaddr ?? 0n), littleEndian);
			view.setBigUint64(at + 0x18, BigInt(seg.vaddr ?? 0n), littleEndian);
			view.setBigUint64(at + 0x20, 64n, littleEndian);
			view.setBigUint64(at + 0x28, 64n, littleEndian);
			view.setBigUint64(at + 0x30, BigInt(seg.align ?? 16384n), littleEndian);
		} else {
			view.setUint32(at + 0x04, Number(seg.offset ?? 0), littleEndian);
			view.setUint32(at + 0x08, Number(seg.vaddr ?? 0), littleEndian);
			view.setUint32(at + 0x0c, Number(seg.vaddr ?? 0), littleEndian);
			view.setUint32(at + 0x10, 64, littleEndian);
			view.setUint32(at + 0x14, 64, littleEndian);
			view.setUint32(at + 0x18, 5, littleEndian);
			view.setUint32(at + 0x1c, Number(seg.align ?? 4096), littleEndian);
		}
	});

	return buf;
}

/**
 * Build a valid ZIP archive buffer in pure Node.
 * Supports STORE (method 0), DEFLATE (method 8), custom local extra padding
 * (to simulate zipalign -P 16), ZIP comments, and optional ZIP64 EOCD.
 */
function buildZip(entries, { comment = "", forceZip64 = false } = {}) {
	const localChunks = [];
	const cdChunks = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBuf = Buffer.from(entry.name, "utf8");
		const data = Buffer.isBuffer(entry.data)
			? entry.data
			: Buffer.from(entry.data ?? "");
		const method = entry.method ?? 0;
		const payload = method === 8 ? deflateRawSync(data) : data;
		const entryCrc = crc32(data) >>> 0;

		let localExtra = entry.localExtra ?? Buffer.alloc(0);
		if (entry.alignTo && method === 0) {
			const unpaddedDataOffset = offset + 30 + nameBuf.length + localExtra.length;
			const rem = unpaddedDataOffset % entry.alignTo;
			const padLen = rem === 0 ? 0 : entry.alignTo - rem;
			if (padLen > 0) {
				localExtra = Buffer.concat([localExtra, Buffer.alloc(padLen)]);
			}
		}

		const lfh = Buffer.alloc(30);
		lfh.writeUInt32LE(0x04034b50, 0);
		lfh.writeUInt16LE(20, 4); // version needed
		lfh.writeUInt16LE(0x0800, 6); // UTF-8
		lfh.writeUInt16LE(method, 8);
		lfh.writeUInt32LE(entryCrc, 14);
		lfh.writeUInt32LE(payload.length, 18);
		lfh.writeUInt32LE(data.length, 22);
		lfh.writeUInt16LE(nameBuf.length, 26);
		lfh.writeUInt16LE(localExtra.length, 28);

		const localHeaderOffset = offset;
		localChunks.push(lfh, nameBuf, localExtra, payload);
		offset += lfh.length + nameBuf.length + localExtra.length + payload.length;

		const cdExtra = entry.cdExtra ?? Buffer.alloc(0);
		const cdh = Buffer.alloc(46);
		cdh.writeUInt32LE(0x02014b50, 0);
		cdh.writeUInt16LE(20, 4);
		cdh.writeUInt16LE(20, 6);
		cdh.writeUInt16LE(0x0800, 8);
		cdh.writeUInt16LE(method, 10);
		cdh.writeUInt32LE(entryCrc, 16);
		cdh.writeUInt32LE(payload.length, 20);
		cdh.writeUInt32LE(data.length, 24);
		cdh.writeUInt16LE(nameBuf.length, 28);
		cdh.writeUInt16LE(cdExtra.length, 30);
		cdh.writeUInt16LE(0, 32); // comment len
		cdh.writeUInt32LE(localHeaderOffset, 42);
		cdChunks.push(cdh, nameBuf, cdExtra);
	}

	const cdBuf = Buffer.concat(cdChunks);
	const cdOffset = offset;
	const commentBuf = Buffer.from(comment, "utf8");
	const tailChunks = [];

	if (forceZip64) {
		const z64EocdOffset = cdOffset + cdBuf.length;
		const z64Eocd = Buffer.alloc(56);
		z64Eocd.writeUInt32LE(0x06064b50, 0);
		z64Eocd.writeBigUInt64LE(44n, 4);
		z64Eocd.writeUInt16LE(45, 12);
		z64Eocd.writeUInt16LE(45, 14);
		z64Eocd.writeUInt32LE(0, 16);
		z64Eocd.writeUInt32LE(0, 20);
		z64Eocd.writeBigUInt64LE(BigInt(entries.length), 24);
		z64Eocd.writeBigUInt64LE(BigInt(entries.length), 32);
		z64Eocd.writeBigUInt64LE(BigInt(cdBuf.length), 40);
		z64Eocd.writeBigUInt64LE(BigInt(cdOffset), 48);

		const z64Locator = Buffer.alloc(20);
		z64Locator.writeUInt32LE(0x07064b50, 0);
		z64Locator.writeUInt32LE(0, 4);
		z64Locator.writeBigUInt64LE(BigInt(z64EocdOffset), 8);
		z64Locator.writeUInt32LE(1, 16);

		const eocd = Buffer.alloc(22);
		eocd.writeUInt32LE(0x06054b50, 0);
		eocd.writeUInt16LE(0xffff, 4);
		eocd.writeUInt16LE(0xffff, 6);
		eocd.writeUInt16LE(0xffff, 8);
		eocd.writeUInt16LE(0xffff, 10);
		eocd.writeUInt32LE(0xffffffff, 12);
		eocd.writeUInt32LE(0xffffffff, 16);
		eocd.writeUInt16LE(commentBuf.length, 20);

		tailChunks.push(z64Eocd, z64Locator, eocd, commentBuf);
	} else {
		const eocd = Buffer.alloc(22);
		eocd.writeUInt32LE(0x06054b50, 0);
		eocd.writeUInt16LE(0, 4);
		eocd.writeUInt16LE(0, 6);
		eocd.writeUInt16LE(entries.length, 8);
		eocd.writeUInt16LE(entries.length, 10);
		eocd.writeUInt32LE(cdBuf.length, 12);
		eocd.writeUInt32LE(cdOffset, 16);
		eocd.writeUInt16LE(commentBuf.length, 20);
		tailChunks.push(eocd, commentBuf);
	}

	return Buffer.concat([...localChunks, cdBuf, ...tailChunks]);
}

function writeApkFixture(filename, entries, options) {
	const fullPath = join(TEMP_ROOT, filename);
	mkdirSync(dirname(fullPath), { recursive: true });
	writeFileSync(fullPath, buildZip(entries, options));
	return fullPath;
}

const VALID_BADGING = [
	"package: name='app.minute92.game' versionCode='10000' versionName='1.0.0' compileSdkVersion='37' compileSdkVersionCodename='17'",
	"sdkVersion:'26'",
	"targetSdkVersion:'37'",
	"uses-permission: name='app.minute92.game.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'",
	"application-label:'92nd Minute'",
].join("\n");

const VALID_ZIPALIGN = [
	"Verifying alignment of app-release.apk (4)...",
	"      50 AndroidManifest.xml (OK - compressed)",
	"   16384 lib/arm64-v8a/libminute92_lib.so (OK)",
	"Verification succesful",
].join("\n");

const VALID_APKSIGNER = [
	"Verifies",
	"Verified using v1 scheme (JAR signing): false",
	"Verified using v2 scheme (APK Signature Scheme v2): true",
	"Verified using v3 scheme (APK Signature Scheme v3): true",
	"Verified using v3.1 scheme (APK Signature Scheme v3.1): false",
	"Verified using v4 scheme (APK Signature Scheme v4): false",
	"Number of signers: 1",
	"Signer #1 certificate DN: CN=92nd Minute, O=Minute92",
	"Signer #1 certificate SHA-256 digest: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
].join("\n");

/**
 * Create a temporary synthetic ANDROID_HOME containing runnable mock
 * aapt2, zipalign, and apksigner wrappers on Windows (.cmd/.bat) or Linux.
 */
function createMockSdk(dirName, scenario) {
	const sdkRoot = join(TEMP_ROOT, dirName);
	const oldVerDir = join(sdkRoot, "build-tools", "36.0.0");
	const rcVerDir = join(sdkRoot, "build-tools", "37.0.0-rc1");
	const newVerDir = join(sdkRoot, "build-tools", "37.0.0");
	mkdirSync(oldVerDir, { recursive: true });
	mkdirSync(rcVerDir, { recursive: true });
	mkdirSync(newVerDir, { recursive: true });

	const statePath = join(sdkRoot, "mock-state.json");
	const logPath = join(sdkRoot, "invocations.log");
	writeFileSync(statePath, JSON.stringify(scenario));

	const runnerPath = join(sdkRoot, "mock-runner.mjs");
	writeFileSync(
		runnerPath,
		`import { appendFileSync, readFileSync } from "node:fs";
const [tool, statePath, logPath, ...args] = process.argv.slice(2);
appendFileSync(logPath, JSON.stringify({ tool, args }) + "\\n");
const state = JSON.parse(readFileSync(statePath, "utf8"))[tool] || { status: 0, stdout: "", stderr: "" };
if (state.stdout) process.stdout.write(state.stdout);
if (state.stderr) process.stderr.write(state.stderr);
process.exit(state.status ?? 0);
`,
	);

	const installWrapper = (targetDir, toolName, ext) => {
		const filePath = join(targetDir, `${toolName}${ext}`);
		if (process.platform === "win32") {
			writeFileSync(
				filePath,
				`@echo off\r\n"${process.execPath}" "${runnerPath}" "${toolName}" "${statePath}" "${logPath}" %*\r\n`,
			);
		} else {
			writeFileSync(
				filePath,
				`#!/bin/sh\nexec "${process.execPath}" "${runnerPath}" "${toolName}" "${statePath}" "${logPath}" "$@"\n`,
			);
			chmodSync(filePath, 0o755);
		}
	};

	const skipTools = new Set(scenario.missingTools ?? []);
	for (const tool of ["aapt2", "zipalign", "apksigner"]) {
		if (skipTools.has(tool)) continue;
		const ext =
			process.platform === "win32"
				? tool === "apksigner"
					? ".bat"
					: ".cmd"
				: "";
		installWrapper(newVerDir, tool, ext);
	}
	// Put dummy markers in older/rc versions so version precedence is also exercised.
	if (process.platform === "win32") {
		writeFileSync(join(oldVerDir, "aapt2.cmd"), "@echo off\r\nexit /b 99\r\n");
		writeFileSync(join(rcVerDir, "aapt2.cmd"), "@echo off\r\nexit /b 98\r\n");
	} else {
		for (const d of [oldVerDir, rcVerDir]) {
			const p = join(d, "aapt2");
			writeFileSync(p, "#!/bin/sh\nexit 99\n");
			chmodSync(p, 0o755);
		}
	}

	return { sdkRoot, logPath };
}

describe("parseArgs", () => {
	it("parses default single APK argument", () => {
		assert.deepEqual(parseArgs(["app-arm64.apk"]), {
			help: false,
			universal: false,
			apkPath: "app-arm64.apk",
			error: null,
		});
	});

	it("accepts --universal before or after the APK path", () => {
		assert.deepEqual(parseArgs(["--universal", "app.apk"]), {
			help: false,
			universal: true,
			apkPath: "app.apk",
			error: null,
		});
		assert.deepEqual(parseArgs(["app.apk", "--universal"]), {
			help: false,
			universal: true,
			apkPath: "app.apk",
			error: null,
		});
	});

	it("handles --help, --, unknown options, and invalid positional counts", () => {
		assert.equal(parseArgs(["--help"]).help, true);
		assert.equal(parseArgs(["-h"]).help, true);
		assert.equal(parseArgs(["--", "-weird.apk"]).apkPath, "-weird.apk");
		assert.match(parseArgs([]).error, /Missing required/);
		assert.match(parseArgs(["a.apk", "b.apk"]).error, /single APK/);
		assert.match(parseArgs(["--bad-flag", "a.apk"]).error, /Unknown option/);
	});
});

describe("withZipArchive", () => {
	it("reads STORE, DEFLATE, padded zipalign local headers, and comments", () => {
		const arm64Elf = buildSyntheticElf({ is64: true, machine: 183 });
		const apkPath = writeApkFixture(
			"zip-reader-test.apk",
			[
				{ name: "AndroidManifest.xml", data: "manifest", method: 8 },
				{
					name: "lib/arm64-v8a/libminute92_lib.so",
					data: arm64Elf,
					method: 0,
					alignTo: 16384,
				},
			],
			{ comment: "synthetic APK comment" },
		);

		withZipArchive(apkPath, ({ entries, readEntry }) => {
			assert.equal(entries.length, 2);
			const manifest = readEntry(entries[0]);
			assert.equal(manifest.data.toString("utf8"), "manifest");
			const lib = readEntry(entries[1]);
			assert.deepEqual(lib.data, arm64Elf);
			assert.equal(lib.dataOffset % 16384, 0);
		});
	});

	it("supports ZIP64 EOCD records", () => {
		const apkPath = writeApkFixture(
			"zip64-test.apk",
			[{ name: "AndroidManifest.xml", data: "z64-manifest", method: 8 }],
			{ forceZip64: true },
		);
		withZipArchive(apkPath, ({ entries, readEntry }) => {
			assert.equal(entries.length, 1);
			assert.equal(readEntry(entries[0]).data.toString("utf8"), "z64-manifest");
		});
	});
});

describe("inspectElf", () => {
	it("accepts 64-bit ELF with 16 KB and 64 KB aligned PT_LOAD segments", () => {
		const elf16 = buildSyntheticElf({
			is64: true,
			machine: 183,
			segments: [
				{ type: 1, offset: 0x0n, vaddr: 0x0n, align: 16384n },
				{ type: 1, offset: 0x4120n, vaddr: 0x104120n, align: 65536n },
			],
		});
		const info = inspectElf(elf16);
		assert.equal(info.is64, true);
		assert.equal(info.machine, 183);
		assert.equal(info.is16KbAligned, true);
		assert.equal(info.minAlign, 16384n);
		assert.deepEqual(info.alignmentErrors, []);
	});

	it("rejects 64-bit ELF with 4 KB PT_LOAD alignment or incongruent offsets", () => {
		const elf4k = buildSyntheticElf({
			is64: true,
			machine: 183,
			segments: [{ type: 1, offset: 0n, vaddr: 0n, align: 4096n }],
		});
		const info4k = inspectElf(elf4k);
		assert.equal(info4k.is16KbAligned, false);
		assert.match(info4k.alignmentErrors[0], /p_align=4096/);

		const incongruent = buildSyntheticElf({
			is64: true,
			machine: 62,
			segments: [{ type: 1, offset: 0x1000n, vaddr: 0x2000n, align: 16384n }],
		});
		const infoInc = inspectElf(incongruent);
		assert.equal(infoInc.is16KbAligned, false);
		assert.match(infoInc.alignmentErrors[0], /not congruent mod 16384/);
	});

	it("rejects ELF with zero PT_LOAD segments or invalid magic", () => {
		const noLoad = buildSyntheticElf({ is64: true, segments: [] });
		const info = inspectElf(noLoad);
		assert.equal(info.is16KbAligned, false);
		assert.match(info.alignmentErrors[0], /no PT_LOAD/);

		assert.throws(() => inspectElf(Buffer.from("not an elf".repeat(10))), /bad magic/);
	});
});

describe("verifyApkArchive", () => {
	const arm64Elf = buildSyntheticElf({ is64: true, machine: 183 });
	const x86_64Elf = buildSyntheticElf({ is64: true, machine: 62 });
	const armv7Elf = buildSyntheticElf({ is64: false, machine: 40 });

	it("passes default arm64-v8a APK and --universal APK", () => {
		const arm64Apk = writeApkFixture("valid-arm64.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const res1 = verifyApkArchive(arm64Apk, {
			universal: false,
			log: silentLog,
		});
		assert.deepEqual(res1.problems, []);

		const universalApk = writeApkFixture("valid-universal.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/armeabi-v7a/libminute92_lib.so",
				data: armv7Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/x86_64/libminute92_lib.so",
				data: x86_64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const res2 = verifyApkArchive(universalApk, {
			universal: true,
			log: silentLog,
		});
		assert.deepEqual(res2.problems, []);
	});

	it("fails on unexpected ABI in default mode, missing ABI in universal mode, or wrong library name", () => {
		const extraAbiApk = writeApkFixture("extra-abi.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/armeabi-v7a/libminute92_lib.so",
				data: armv7Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const resDefault = verifyApkArchive(extraAbiApk, {
			universal: false,
			log: silentLog,
		});
		assert.ok(
			resDefault.problems.some((p) => /unexpected ABI\(s\): armeabi-v7a/.test(p)),
		);

		const resUnivMissing = verifyApkArchive(extraAbiApk, {
			universal: true,
			log: silentLog,
		});
		assert.ok(
			resUnivMissing.problems.some((p) =>
				/missing native libraries for ABI\(s\): x86_64/.test(p),
			),
		);

		const wrongLibApk = writeApkFixture("wrong-lib.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libwrong_name.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const resWrongLib = verifyApkArchive(wrongLibApk, {
			universal: false,
			log: silentLog,
		});
		assert.ok(
			resWrongLib.problems.some((p) =>
				/missing required app library lib\/arm64-v8a\/libminute92_lib\.so/.test(p),
			),
		);
	});

	it("fails on misaligned uncompressed .so, wrong ELF machine, or AAB-shaped archive", () => {
		const unalignedZipApk = writeApkFixture("unaligned-zip.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{ name: "lib/arm64-v8a/libminute92_lib.so", data: arm64Elf, method: 0 },
		]);
		const resUnaligned = verifyApkArchive(unalignedZipApk, {
			universal: false,
			log: silentLog,
		});
		assert.ok(
			resUnaligned.problems.some((p) => /not 16 KB \(16384-byte\) aligned/.test(p)),
		);

		const wrongArchApk = writeApkFixture("wrong-arch.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: x86_64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const resArch = verifyApkArchive(wrongArchApk, {
			universal: false,
			log: silentLog,
		});
		assert.ok(resArch.problems.some((p) => /ELF machine 62/.test(p)));

		const fakeAab = writeApkFixture("looks-like.aab", [
			{ name: "base/manifest/AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "base/lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 8,
			},
		]);
		const resAab = verifyApkArchive(fakeAab, {
			universal: false,
			log: silentLog,
		});
		assert.ok(resAab.problems.some((p) => /looks like an AAB/.test(p)));
	});

	it("accepts deflated 16 KB ELF and rejects any secondary 4 KB aligned .so", () => {
		const deflatedApk = writeApkFixture("deflated-arm64.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 8,
			},
		]);
		assert.deepEqual(
			verifyApkArchive(deflatedApk, { universal: false, log: silentLog })
				.problems,
			[],
		);

		const badExtraElf = buildSyntheticElf({
			is64: true,
			machine: 183,
			segments: [{ type: 1, offset: 0n, vaddr: 0n, align: 4096n }],
		});
		const mixedApk = writeApkFixture("secondary-4k.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/arm64-v8a/libc++_shared.so",
				data: badExtraElf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const resMixed = verifyApkArchive(mixedApk, {
			universal: false,
			log: silentLog,
		});
		assert.ok(
			resMixed.problems.some(
				(p) => p.includes("libc++_shared.so") && p.includes("p_align=4096"),
			),
		);
	});
});

describe("build-tools discovery and parsers", () => {
	it("orders build-tools versions newest-first with stable over rc", () => {
		const sorted = [
			"36.0.0",
			"37.0.0-rc1",
			"9.0.0",
			"37.0.0",
			"37.0.0-rc2",
			"36.1.0",
		].sort(compareBuildToolsVersions);
		assert.deepEqual(sorted, [
			"37.0.0",
			"37.0.0-rc2",
			"37.0.0-rc1",
			"36.1.0",
			"36.0.0",
			"9.0.0",
		]);
	});

	it("discovers tools per platform from ANDROID_HOME or ANDROID_SDK_ROOT", () => {
		const sdkRoot = join(TEMP_ROOT, "platform-discovery-sdk");
		mkdirSync(join(sdkRoot, "build-tools", "37.0.0"), { recursive: true });
		mkdirSync(join(sdkRoot, "build-tools", "37.0.0-rc1"), { recursive: true });
		writeFileSync(join(sdkRoot, "build-tools", "37.0.0-rc1", "aapt2.exe"), "");
		writeFileSync(join(sdkRoot, "build-tools", "37.0.0", "aapt2.exe"), "");
		writeFileSync(join(sdkRoot, "build-tools", "37.0.0", "apksigner.bat"), "");
		writeFileSync(join(sdkRoot, "build-tools", "37.0.0", "apksigner"), "");

		const winAapt2 = findBuildTool("aapt2", {
			env: { ANDROID_HOME: sdkRoot },
			platform: "win32",
		});
		assert.equal(winAapt2?.version, "37.0.0");
		assert.ok(winAapt2?.path.endsWith("aapt2.exe"));

		const winSigner = findBuildTool("apksigner", {
			env: { ANDROID_SDK_ROOT: sdkRoot },
			platform: "win32",
		});
		assert.ok(winSigner?.path.endsWith("apksigner.bat"));

		const linuxSigner = findBuildTool("apksigner", {
			env: { ANDROID_HOME: sdkRoot },
			platform: "linux",
		});
		assert.ok(linuxSigner?.path.endsWith("apksigner"));
	});

	it("validates aapt2 badging rules accurately", () => {
		const modern = VALID_BADGING.replace("sdkVersion:", "minSdkVersion: ");
		assert.equal(parseAapt2Badging(modern).minSdk, 26);
		assert.equal(parseAapt2Badging(modern.replace("minSdkVersion: '26'", "minSdkVersion: '27'")).minSdk, 27);
		const good = validateManifest(parseAapt2Badging(VALID_BADGING));
		assert.deepEqual(good.problems, []);
		assert.deepEqual(good.warnings, []);

		const newerTarget = validateManifest(
			parseAapt2Badging(
				"package: name='app.minute92.game' versionCode='2' versionName='1.1.0'\r\nsdkVersion:'26'\r\ntargetSdkVersion:'38'\r\n",
			),
		);
		assert.deepEqual(newerTarget.problems, []);

		const bad = validateManifest(
			parseAapt2Badging(
				[
					"package: name='app.other.game' versionCode='0' versionName=''",
					"targetSdkVersion:'36'",
					"uses-permission: name='android.permission.INTERNET'",
					"uses-permission-sdk-23: name='android.permission.CAMERA'",
					"uses-permission: name='app.other.game.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'",
					"application-debuggable",
				].join("\n"),
			),
		);
		assert.ok(bad.problems.some((p) => /package name/.test(p)));
		assert.ok(bad.problems.some((p) => /versionCode/.test(p)));
		assert.ok(bad.problems.some((p) => /versionName/.test(p)));
		assert.ok(bad.problems.some((p) => /minSdkVersion is missing/.test(p)));
		assert.ok(bad.problems.some((p) => /targetSdkVersion is 36/.test(p)));
		assert.ok(
			bad.problems.some(
				(p) =>
					p.includes("android.permission.INTERNET") &&
					p.includes("android.permission.CAMERA") &&
					p.includes("app.other.game.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"),
			),
		);
		assert.equal(bad.warnings.length, 1);
	});

	it("validates zipalign and apksigner outputs", () => {
		assert.equal(
			validateZipalignResult({
				ok: true,
				status: 0,
				stdout: VALID_ZIPALIGN,
				stderr: "",
			}).ok,
			true,
		);
		assert.equal(
			validateZipalignResult({
				ok: false,
				status: 1,
				stdout:
					"   1234 lib/arm64-v8a/libminute92_lib.so (BAD - 1234)\nVerification FAILED\n",
				stderr: "",
			}).ok,
			false,
		);

		const parsed = parseApksignerOutput(VALID_APKSIGNER);
		assert.equal(parsed.verifies, true);
		assert.equal(parsed.schemes.v2, true);
		assert.equal(parsed.schemes.v3, true);
		assert.equal(
			validateApksignerResult({
				ok: true,
				status: 0,
				stdout: VALID_APKSIGNER,
				stderr: "",
			}).ok,
			true,
		);

		const v1Only = validateApksignerResult({
			ok: true,
			status: 0,
			stdout:
				"Verifies\nVerified using v1 scheme (JAR signing): true\nVerified using v2 scheme (APK Signature Scheme v2): false\n",
			stderr: "",
		});
		assert.equal(v1Only.ok, false);
		assert.match(v1Only.problem, /v2\/v3/);
	});
});

describe("end-to-end CLI with mock ANDROID_HOME (including spaces & parentheses)", () => {
	const arm64Elf = buildSyntheticElf({ is64: true, machine: 183 });
	const x86_64Elf = buildSyntheticElf({ is64: true, machine: 62 });
	const armv7Elf = buildSyntheticElf({ is64: false, machine: 40 });

	it("passes arm64-v8a default and --universal APKs via CLI and invokes exact SDK commands", () => {
		const { sdkRoot, logPath } = createMockSdk("sdk with spaces (test)", {
			aapt2: { status: 0, stdout: VALID_BADGING },
			zipalign: { status: 0, stdout: VALID_ZIPALIGN },
			apksigner: { status: 0, stdout: VALID_APKSIGNER },
		});

		const arm64Apk = writeApkFixture("builds (release)/92nd Minute arm64.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);

		const stdout = execFileSync(process.execPath, [VERIFY_SCRIPT, arm64Apk], {
			encoding: "utf8",
			env: { ...process.env, ANDROID_HOME: sdkRoot, ANDROID_SDK_ROOT: "" },
		});
		assert.match(stdout, /Android APK verification passed\./);
		assert.match(stdout, /build-tools 37\.0\.0/);

		const calls = readFileSync(logPath, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
		assert.deepEqual(calls.map((c) => c.tool), [
			"aapt2",
			"zipalign",
			"apksigner",
		]);
		assert.deepEqual(calls[0].args, ["dump", "badging", arm64Apk]);
		assert.deepEqual(calls[1].args, ["-c", "-P", "16", "-v", "4", arm64Apk]);
		assert.deepEqual(calls[2].args, [
			"verify",
			"--verbose",
			"--print-certs",
			arm64Apk,
		]);

		const univApk = writeApkFixture("builds (release)/92nd Minute universal.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/armeabi-v7a/libminute92_lib.so",
				data: armv7Elf,
				method: 0,
				alignTo: 16384,
			},
			{
				name: "lib/x86_64/libminute92_lib.so",
				data: x86_64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);
		const univOut = execFileSync(
			process.execPath,
			[VERIFY_SCRIPT, "--universal", univApk],
			{
				encoding: "utf8",
				env: { ...process.env, ANDROID_HOME: sdkRoot, ANDROID_SDK_ROOT: "" },
			},
		);
		assert.match(univOut, /Android APK verification passed\./);
	});

	it("fails cleanly when ANDROID_HOME is unset or signing/manifest checks fail", () => {
		const arm64Apk = writeApkFixture("unsigned-check.apk", [
			{ name: "AndroidManifest.xml", data: "binxml", method: 8 },
			{
				name: "lib/arm64-v8a/libminute92_lib.so",
				data: arm64Elf,
				method: 0,
				alignTo: 16384,
			},
		]);

		const missingSdkRes = verifyApk(arm64Apk, {
			env: { ...process.env, ANDROID_HOME: "", ANDROID_SDK_ROOT: "" },
			log: silentLog,
		});
		assert.equal(missingSdkRes.ok, false);
		assert.ok(
			missingSdkRes.problems.some((p) => /ANDROID_HOME.*not set/.test(p)),
		);

		const { sdkRoot } = createMockSdk("sdk-fail-checks", {
			aapt2: {
				status: 0,
				stdout: `${VALID_BADGING}\nuses-permission: name='android.permission.INTERNET'\n`,
			},
			zipalign: {
				status: 1,
				stdout:
					"   1200 lib/arm64-v8a/libminute92_lib.so (BAD - 1200)\nVerification FAILED\n",
			},
			apksigner: {
				status: 1,
				stderr: "DOES NOT VERIFY\nERROR: No APK Signature Scheme v2/v3 found\n",
			},
		});

		assert.throws(
			() =>
				execFileSync(process.execPath, [VERIFY_SCRIPT, arm64Apk], {
					encoding: "utf8",
					stdio: "pipe",
					env: { ...process.env, ANDROID_HOME: sdkRoot, ANDROID_SDK_ROOT: "" },
				}),
			(err) => {
				assert.equal(err.status, 1);
				assert.match(err.stderr, /android\.permission\.INTERNET/);
				assert.match(err.stderr, /zipalign -c -P 16 -v 4 failed/);
				assert.match(err.stderr, /APK signature verification failed/);
				return true;
			},
		);
	});

	it("exits 0 on --help and 1 on missing argument", () => {
		const helpOut = execFileSync(process.execPath, [VERIFY_SCRIPT, "--help"], {
			encoding: "utf8",
			stdio: "pipe",
		});
		assert.match(helpOut, /Usage: node tools\/verify-android\.mjs/);

		assert.throws(
			() =>
				execFileSync(process.execPath, [VERIFY_SCRIPT], {
					encoding: "utf8",
					stdio: "pipe",
				}),
			(err) => err.status === 1 && /Missing required/.test(err.stderr),
		);
	});
});
