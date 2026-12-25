#!/usr/bin/env node
/**
 * Verifies an installable Android APK for 92nd Minute (app.minute92.game).
 *
 * Checks performed:
 * 1. Valid APK ZIP archive containing AndroidManifest.xml and expected ABIs:
 *    - default: arm64-v8a only
 *    - --universal: arm64-v8a, armeabi-v7a, and x86_64
 * 2. Presence of lib/<abi>/libminute92_lib.so for every expected ABI.
 * 3. ELF header + ABI architecture validation for every lib/<abi>/*.so,
 *    including 16 KB (16384-byte) PT_LOAD alignment and page-offset congruence
 *    for all 64-bit shared libraries, plus 16 KB ZIP offset alignment for
 *    uncompressed .so entries.
 * 4. Manifest verification via Android SDK aapt2:
 *    - package name app.minute92.game with valid versionCode & versionName
 *    - minSdkVersion === 26
 *    - targetSdkVersion >= 37
 *    - permission-free release (only AndroidX's own
 *      app.minute92.game.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION is allowed)
 * 5. Alignment verification via Android SDK zipalign (-c -P 16 -v 4).
 * 6. Signature verification via Android SDK apksigner (verify --verbose --print-certs),
 *    requiring a valid v2/v3+ APK Signature Scheme.
 *
 * Usage:
 *   node tools/verify-android.mjs [--universal] <app.apk>
 */

import { spawnSync } from "node:child_process";
import {
	closeSync,
	existsSync,
	fstatSync,
	openSync,
	readdirSync,
	readSync,
	realpathSync,
	statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, inflateRawSync } from "node:zlib";
import { packageId } from "./android-id.mjs";

export const CONFIG = Object.freeze({
	packageName: packageId,
	appLibrary: "libminute92_lib.so",
	minSdk: 26,
	minTargetSdk: 37,
	pageSize: 16384,
	pageSizeBig: 16384n,
	defaultAbis: Object.freeze(["arm64-v8a"]),
	universalAbis: Object.freeze(["arm64-v8a", "armeabi-v7a", "x86_64"]),
	allowedPermissions: Object.freeze([
		packageId + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
	]),
});

const ALLOWED_PERMISSION_SET = new Set(CONFIG.allowedPermissions);

const ABI_ELF_SPEC = Object.freeze({
	"arm64-v8a": {
		is64: true,
		littleEndian: true,
		machine: 183,
		machineName: "EM_AARCH64",
	},
	x86_64: {
		is64: true,
		littleEndian: true,
		machine: 62,
		machineName: "EM_X86_64",
	},
	"armeabi-v7a": {
		is64: false,
		littleEndian: true,
		machine: 40,
		machineName: "EM_ARM",
	},
});

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;
const ELF_MAGIC = 0x7f454c46;
const ET_DYN = 3;
const PT_LOAD = 1;

export const USAGE = [
	"Usage: node tools/verify-android.mjs [--universal] <app.apk>",
	"",
	"Verifies an installable Android APK for 92nd Minute (app.minute92.game).",
	"",
	"Options:",
	"  --universal   Expect arm64-v8a, armeabi-v7a, and x86_64 native libraries",
	"                (default expects arm64-v8a only)",
	"  -h, --help    Show this help message",
].join("\n");

/** Parse CLI arguments (supports --universal before or after <app.apk>). */
export function parseArgs(argv) {
	let universal = false;
	let help = false;
	let endOfOptions = false;
	const positionals = [];

	for (const arg of argv) {
		if (!endOfOptions && arg === "--") {
			endOfOptions = true;
			continue;
		}
		if (!endOfOptions && (arg === "-h" || arg === "--help")) {
			help = true;
			continue;
		}
		if (!endOfOptions && arg === "--universal") {
			universal = true;
			continue;
		}
		if (!endOfOptions && arg.startsWith("-")) {
			return {
				help: false,
				universal,
				apkPath: null,
				error: `Unknown option: ${arg}`,
			};
		}
		positionals.push(arg);
	}

	if (help) {
		return { help: true, universal, apkPath: null, error: null };
	}
	if (positionals.length === 0) {
		return {
			help: false,
			universal,
			apkPath: null,
			error: "Missing required <app.apk> argument.",
		};
	}
	if (positionals.length > 1) {
		return {
			help: false,
			universal,
			apkPath: null,
			error: `Expected a single APK argument, received ${positionals.length}.`,
		};
	}
	return { help: false, universal, apkPath: positionals[0], error: null };
}

function readExact(fd, length, position) {
	const buf = Buffer.allocUnsafe(length);
	let total = 0;
	while (total < length) {
		const n = readSync(fd, buf, total, length - total, position + total);
		if (n === 0) {
			throw new Error(
				`Unexpected EOF reading ${length} bytes at offset ${position}`,
			);
		}
		total += n;
	}
	return buf;
}

function safeBigIntToNumber(value, label) {
	if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
		throw new Error(`${label} exceeds safe integer range`);
	}
	return Number(value);
}

/**
 * Pure-Node ZIP archive reader using built-in node:fs and node:zlib.
 * Supports STORE, DEFLATE, ZIP comments, ZIP64, and zipalign local extra padding.
 */
export function withZipArchive(filePath, fn) {
	const fd = openSync(filePath, "r");
	try {
		const { size } = fstatSync(fd);
		if (size < 22) {
			throw new Error("File is too small to be a valid ZIP/APK archive");
		}

		const tailLen = Math.min(size, 65557);
		const tailStart = size - tailLen;
		const tail = readExact(fd, tailLen, tailStart);

		let eocdRel = -1;
		for (let i = tailLen - 22; i >= 0; i--) {
			if (tail.readUInt32LE(i) !== ZIP_EOCD_SIG) continue;
			const commentLen = tail.readUInt16LE(i + 20);
			if (i + 22 + commentLen === tailLen) {
				eocdRel = i;
				break;
			}
		}
		if (eocdRel < 0) {
			throw new Error("End of Central Directory record not found (not a ZIP/APK)");
		}

		const eocdFileOffset = tailStart + eocdRel;
		const diskNum = tail.readUInt16LE(eocdRel + 4);
		const cdStartDisk = tail.readUInt16LE(eocdRel + 6);
		let cdEntries = tail.readUInt16LE(eocdRel + 10);
		let cdSize = tail.readUInt32LE(eocdRel + 12);
		let cdOffset = tail.readUInt32LE(eocdRel + 16);

		const needsZip64 =
			diskNum === 0xffff ||
			cdStartDisk === 0xffff ||
			cdEntries === 0xffff ||
			cdSize === 0xffffffff ||
			cdOffset === 0xffffffff;

		if (needsZip64) {
			if (eocdFileOffset < 20) {
				throw new Error("Corrupt ZIP64 archive: missing ZIP64 EOCD locator");
			}
			const locator = readExact(fd, 20, eocdFileOffset - 20);
			if (locator.readUInt32LE(0) !== ZIP64_EOCD_LOCATOR_SIG) {
				throw new Error("Corrupt ZIP64 archive: invalid ZIP64 EOCD locator");
			}
			const z64Offset = safeBigIntToNumber(
				locator.readBigUInt64LE(8),
				"ZIP64 EOCD offset",
			);
			if (z64Offset + 56 > size) {
				throw new Error("Corrupt ZIP64 archive: ZIP64 EOCD out of bounds");
			}
			const z64 = readExact(fd, 56, z64Offset);
			if (z64.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
				throw new Error("Corrupt ZIP64 archive: invalid ZIP64 EOCD signature");
			}
			const z64Disk = z64.readUInt32LE(16);
			const z64CdDisk = z64.readUInt32LE(20);
			if (z64Disk !== 0 || z64CdDisk !== 0) {
				throw new Error("Multi-disk ZIP archives are not supported");
			}
			cdEntries = safeBigIntToNumber(
				z64.readBigUInt64LE(32),
				"ZIP64 entry count",
			);
			cdSize = safeBigIntToNumber(
				z64.readBigUInt64LE(40),
				"ZIP64 central directory size",
			);
			cdOffset = safeBigIntToNumber(
				z64.readBigUInt64LE(48),
				"ZIP64 central directory offset",
			);
		} else if (diskNum !== 0 || cdStartDisk !== 0) {
			throw new Error("Multi-disk ZIP archives are not supported");
		}

		if (cdOffset + cdSize > size) {
			throw new Error("Corrupt ZIP archive: central directory exceeds file size");
		}

		const cd = readExact(fd, cdSize, cdOffset);
		const entries = [];
		let cursor = 0;

		for (let i = 0; i < cdEntries; i++) {
			if (cursor + 46 > cd.length) {
				throw new Error("Corrupt ZIP archive: truncated central directory entry");
			}
			if (cd.readUInt32LE(cursor) !== ZIP_CD_SIG) {
				throw new Error(
					`Corrupt ZIP archive: bad central directory signature at offset ${cursor}`,
				);
			}
			const compressionMethod = cd.readUInt16LE(cursor + 10);
			const entryCrc = cd.readUInt32LE(cursor + 16);
			let compressedSize = cd.readUInt32LE(cursor + 20);
			let uncompressedSize = cd.readUInt32LE(cursor + 24);
			const nameLen = cd.readUInt16LE(cursor + 28);
			const extraLen = cd.readUInt16LE(cursor + 30);
			const commentLen = cd.readUInt16LE(cursor + 32);
			let localHeaderOffset = cd.readUInt32LE(cursor + 42);

			const entryEnd = cursor + 46 + nameLen + extraLen + commentLen;
			if (entryEnd > cd.length) {
				throw new Error("Corrupt ZIP archive: central directory field overflow");
			}

			const name = cd.toString("utf8", cursor + 46, cursor + 46 + nameLen);
			const extraStart = cursor + 46 + nameLen;
			const extra = cd.subarray(extraStart, extraStart + extraLen);

			if (
				uncompressedSize === 0xffffffff ||
				compressedSize === 0xffffffff ||
				localHeaderOffset === 0xffffffff
			) {
				let exOff = 0;
				while (exOff + 4 <= extra.length) {
					const headerId = extra.readUInt16LE(exOff);
					const dataSize = extra.readUInt16LE(exOff + 2);
					const fieldStart = exOff + 4;
					const fieldEnd = fieldStart + dataSize;
					if (fieldEnd > extra.length) break;
					if (headerId === 0x0001) {
						let fPos = fieldStart;
						if (uncompressedSize === 0xffffffff && fPos + 8 <= fieldEnd) {
							uncompressedSize = safeBigIntToNumber(
								extra.readBigUInt64LE(fPos),
								"ZIP64 uncompressed size",
							);
							fPos += 8;
						}
						if (compressedSize === 0xffffffff && fPos + 8 <= fieldEnd) {
							compressedSize = safeBigIntToNumber(
								extra.readBigUInt64LE(fPos),
								"ZIP64 compressed size",
							);
							fPos += 8;
						}
						if (localHeaderOffset === 0xffffffff && fPos + 8 <= fieldEnd) {
							localHeaderOffset = safeBigIntToNumber(
								extra.readBigUInt64LE(fPos),
								"ZIP64 local header offset",
							);
						}
						break;
					}
					exOff = fieldEnd;
				}
			}

			entries.push({
				name,
				compressionMethod,
				crc32: entryCrc,
				compressedSize,
				uncompressedSize,
				localHeaderOffset,
			});
			cursor = entryEnd;
		}

		const readEntry = (entry) => {
			if (entry.localHeaderOffset + 30 > size) {
				throw new Error(`Corrupt ZIP entry ${entry.name}: local header out of bounds`);
			}
			const lfh = readExact(fd, 30, entry.localHeaderOffset);
			if (lfh.readUInt32LE(0) !== ZIP_LFH_SIG) {
				throw new Error(`Corrupt ZIP entry ${entry.name}: invalid local file header`);
			}
			const localNameLen = lfh.readUInt16LE(26);
			const localExtraLen = lfh.readUInt16LE(28);
			const dataOffset = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
			if (dataOffset + entry.compressedSize > size) {
				throw new Error(`Corrupt ZIP entry ${entry.name}: payload exceeds archive size`);
			}
			const raw = readExact(fd, entry.compressedSize, dataOffset);
			let data;
			if (entry.compressionMethod === 0) {
				data = raw;
			} else if (entry.compressionMethod === 8) {
				data = inflateRawSync(raw);
			} else {
				throw new Error(
					`Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.name}`,
				);
			}
			if (data.length !== entry.uncompressedSize) {
				throw new Error(
					`ZIP entry ${entry.name} size mismatch: expected ${entry.uncompressedSize}, got ${data.length}`,
				);
			}
			const actualCrc = crc32(data) >>> 0;
			if (actualCrc !== entry.crc32) {
				throw new Error(
					`ZIP entry ${entry.name} CRC-32 mismatch: expected 0x${entry.crc32.toString(16)}, got 0x${actualCrc.toString(16)}`,
				);
			}
			return { data, dataOffset };
		};

		return fn({ entries, readEntry, fileSize: size });
	} finally {
		closeSync(fd);
	}
}

/**
 * Inspect an ELF shared object's header and PT_LOAD program headers.
 */
export function inspectElf(buf) {
	if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) {
		throw new Error("ELF input must be a Buffer or Uint8Array");
	}
	if (buf.length < 52) {
		throw new Error(`ELF binary too small (${buf.length} bytes)`);
	}
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	if (view.getUint32(0, false) !== ELF_MAGIC) {
		throw new Error("not an ELF file (bad magic)");
	}

	const elfClass = buf[4];
	if (elfClass !== 1 && elfClass !== 2) {
		throw new Error(`unsupported ELF class ${elfClass}`);
	}
	const is64 = elfClass === 2;
	if (is64 && buf.length < 64) {
		throw new Error(`ELF64 header truncated (${buf.length} bytes)`);
	}

	const elfData = buf[5];
	if (elfData !== 1 && elfData !== 2) {
		throw new Error(`unsupported ELF data encoding ${elfData}`);
	}
	const littleEndian = elfData === 1;

	const type = view.getUint16(0x10, littleEndian);
	const machine = view.getUint16(0x12, littleEndian);
	const phoff = is64
		? safeBigIntToNumber(view.getBigUint64(0x20, littleEndian), "e_phoff")
		: view.getUint32(0x1c, littleEndian);
	const phentsize = view.getUint16(is64 ? 0x36 : 0x2a, littleEndian);
	const phnum = view.getUint16(is64 ? 0x38 : 0x2c, littleEndian);

	if (phnum === 0xffff) {
		throw new Error("extended ELF program header count (PN_XNUM) is not supported");
	}
	const minPhentsize = is64 ? 56 : 32;
	if (phnum > 0 && phentsize < minPhentsize) {
		throw new Error(`invalid ELF e_phentsize ${phentsize} (expected >= ${minPhentsize})`);
	}
	if (phoff + phnum * phentsize > buf.length) {
		throw new Error("ELF program header table extends past end of file");
	}

	const loadSegments = [];
	for (let i = 0; i < phnum; i++) {
		const at = phoff + i * phentsize;
		const pType = view.getUint32(at, littleEndian);
		if (pType !== PT_LOAD) continue;
		const offset = is64
			? view.getBigUint64(at + 0x08, littleEndian)
			: BigInt(view.getUint32(at + 0x04, littleEndian));
		const vaddr = is64
			? view.getBigUint64(at + 0x10, littleEndian)
			: BigInt(view.getUint32(at + 0x08, littleEndian));
		const align = is64
			? view.getBigUint64(at + 0x30, littleEndian)
			: BigInt(view.getUint32(at + 0x1c, littleEndian));
		loadSegments.push({ index: i, offset, vaddr, align });
	}

	const alignmentErrors = [];
	if (loadSegments.length === 0) {
		alignmentErrors.push("contains no PT_LOAD segments");
	}

	let minAlign = null;
	for (const seg of loadSegments) {
		if (minAlign === null || seg.align < minAlign) {
			minAlign = seg.align;
		}
		if (is64) {
			const isPow2 = seg.align > 0n && (seg.align & (seg.align - 1n)) === 0n;
			if (seg.align < CONFIG.pageSizeBig || !isPow2) {
				alignmentErrors.push(
					`PT_LOAD[${seg.index}] p_align=${seg.align} (needs power of 2 >= ${CONFIG.pageSize})`,
				);
			}
			if (seg.offset % CONFIG.pageSizeBig !== seg.vaddr % CONFIG.pageSizeBig) {
				alignmentErrors.push(
					`PT_LOAD[${seg.index}] p_offset (0x${seg.offset.toString(16)}) and p_vaddr (0x${seg.vaddr.toString(16)}) are not congruent mod ${CONFIG.pageSize}`,
				);
			}
		}
	}

	return {
		is64,
		littleEndian,
		type,
		machine,
		loadSegments,
		minAlign,
		is16KbAligned: is64 && alignmentErrors.length === 0,
		alignmentErrors,
	};
}

/**
 * Compare Android build-tools version directory names descending (newest first).
 * Prefers stable releases over prereleases of the same numeric version
 * (e.g. 37.0.0 > 37.0.0-rc2 > 37.0.0-rc1 > 36.0.0).
 */
export function compareBuildToolsVersions(a, b) {
	const parse = (v) => {
		const m = /^(\d+(?:\.\d+)*)(?:-(.+))?$/.exec(v);
		if (!m) return null;
		return {
			nums: m[1].split(".").map((part) => Number.parseInt(part, 10)),
			pre: m[2] ?? null,
		};
	};
	const pa = parse(a);
	const pb = parse(b);
	if (pa && !pb) return -1;
	if (!pa && pb) return 1;
	if (!pa && !pb) {
		return b.localeCompare(a, undefined, { numeric: true });
	}
	const len = Math.max(pa.nums.length, pb.nums.length);
	for (let i = 0; i < len; i++) {
		const diff = (pb.nums[i] ?? 0) - (pa.nums[i] ?? 0);
		if (diff !== 0) return diff;
	}
	if (pa.pre === null && pb.pre !== null) return -1;
	if (pa.pre !== null && pb.pre === null) return 1;
	if (pa.pre !== null && pb.pre !== null) {
		return pb.pre.localeCompare(pa.pre, undefined, { numeric: true });
	}
	return 0;
}

export function resolveSdkRoot(env = process.env) {
	const androidHome = env.ANDROID_HOME?.trim();
	if (androidHome) return { sdkRoot: androidHome, source: "ANDROID_HOME" };
	const sdkRoot = env.ANDROID_SDK_ROOT?.trim();
	if (sdkRoot) return { sdkRoot, source: "ANDROID_SDK_ROOT" };
	return { sdkRoot: null, source: null };
}

/**
 * Locate an Android SDK build-tool (aapt2, zipalign, apksigner) from the newest
 * installed build-tools directory under ANDROID_HOME (or ANDROID_SDK_ROOT).
 */
export function findBuildTool(
	toolName,
	{ env = process.env, platform = process.platform } = {},
) {
	const { sdkRoot } = resolveSdkRoot(env);
	if (!sdkRoot) return null;
	const buildToolsDir = join(sdkRoot, "build-tools");
	if (!existsSync(buildToolsDir)) return null;

	const versions = readdirSync(buildToolsDir)
		.filter((name) => {
			try {
				return statSync(join(buildToolsDir, name)).isDirectory();
			} catch {
				return false;
			}
		})
		.sort(compareBuildToolsVersions);

	const candidates =
		platform === "win32"
			? [`${toolName}.exe`, `${toolName}.bat`, `${toolName}.cmd`]
			: [toolName];

	for (const version of versions) {
		for (const candidate of candidates) {
			const fullPath = join(buildToolsDir, version, candidate);
			if (existsSync(fullPath)) {
				return { path: fullPath, version };
			}
		}
	}
	return null;
}

function normalizeNewlines(text) {
	return typeof text === "string" ? text.replace(/\r\n/g, "\n") : "";
}

function quoteCmdArg(arg) {
	if (/[\r\n\0"]/.test(arg)) {
		throw new Error(`Unsafe character in Windows command argument: ${arg}`);
	}
	return `"${arg}"`;
}

/**
 * Execute an Android SDK tool on Windows or Linux.
 * Runs native executables directly without a shell; invokes .bat/.cmd scripts
 * safely via cmd.exe /d /s /c on Windows (required by Node 24's spawn rules).
 */
export function execTool(
	toolPath,
	args,
	{ env = process.env, platform = process.platform } = {},
) {
	const spawnOpts = {
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
		windowsHide: true,
		stdio: ["ignore", "pipe", "pipe"],
		env,
	};
	const isBatch = platform === "win32" && /\.(bat|cmd)$/i.test(toolPath);
	try {
		const res = isBatch
			? spawnSync(
					env.ComSpec || process.env.ComSpec || "cmd.exe",
					[
						"/d",
						"/s",
						"/c",
						`"${[toolPath, ...args].map(quoteCmdArg).join(" ")}"`,
					],
					{ ...spawnOpts, windowsVerbatimArguments: true },
				)
			: spawnSync(toolPath, args, spawnOpts);
		const ok = !res.error && res.status === 0;
		return {
			ok,
			status: typeof res.status === "number" ? res.status : null,
			stdout: normalizeNewlines(res.stdout),
			stderr: normalizeNewlines(res.stderr),
			error: res.error ?? null,
		};
	} catch (err) {
		return {
			ok: false,
			status: null,
			stdout: "",
			stderr: "",
			error: err,
		};
	}
}

/** Parse relevant fields from `aapt2 dump badging <apk>` output. */
export function parseAapt2Badging(output) {
	const text = normalizeNewlines(output);
	const pkgLine = /^package:\s*(.+)$/m.exec(text)?.[1] ?? null;
	const packageName = pkgLine?.match(/\bname='([^']+)'/)?.[1] ?? null;
	const versionCodeRaw = pkgLine?.match(/\bversionCode='([^']+)'/)?.[1] ?? null;
	const versionName = pkgLine?.match(/\bversionName='([^']+)'/)?.[1] ?? null;
	const versionCode =
		versionCodeRaw !== null && /^\d+$/.test(versionCodeRaw)
			? Number.parseInt(versionCodeRaw, 10)
			: null;

	const minSdkRaw = /^(?:minSdkVersion|sdkVersion):\s*'([^']+)'/m.exec(text)?.[1] ?? null;
	const minSdk =
		minSdkRaw !== null && /^\d+$/.test(minSdkRaw)
			? Number.parseInt(minSdkRaw, 10)
			: null;

	const targetSdkRaw = /^targetSdkVersion:'([^']+)'/m.exec(text)?.[1] ?? null;
	const targetSdk =
		targetSdkRaw !== null && /^\d+$/.test(targetSdkRaw)
			? Number.parseInt(targetSdkRaw, 10)
			: null;

	const permissionSet = new Set();
	for (const match of text.matchAll(
		/^uses-permission(?:-[a-z0-9-]+)?:[^\n]*\bname='([^']+)'/gm,
	)) {
		permissionSet.add(match[1]);
	}
	for (const match of text.matchAll(
		/^uses-implied-permission:[^\n]*\bname='([^']+)'/gm,
	)) {
		permissionSet.add(match[1]);
	}

	const debuggable = /^application-debuggable$/m.test(text);

	return {
		packageName,
		versionCode,
		versionCodeRaw,
		versionName,
		minSdk,
		minSdkRaw,
		targetSdk,
		targetSdkRaw,
		permissions: [...permissionSet],
		debuggable,
	};
}

/** Validate parsed aapt2 manifest metadata against 92nd Minute's rules. */
export function validateManifest(badging) {
	const problems = [];
	const notes = [];
	const warnings = [];

	if (!badging.packageName) {
		problems.push("aapt2 could not read package name from AndroidManifest.xml");
	} else if (badging.packageName !== CONFIG.packageName) {
		problems.push(
			`package name is '${badging.packageName}' (expected '${CONFIG.packageName}')`,
		);
	} else {
		notes.push(
			`package ${badging.packageName} (versionName ${badging.versionName ?? "?"}, versionCode ${badging.versionCodeRaw ?? "?"})`,
		);
	}

	if (badging.versionCode === null || badging.versionCode < 1) {
		problems.push(
			`invalid or missing versionCode '${badging.versionCodeRaw ?? ""}' (expected positive integer)`,
		);
	}
	if (!badging.versionName) {
		problems.push("missing versionName in AndroidManifest.xml");
	}

	if (badging.minSdk !== CONFIG.minSdk) {
		problems.push(
			`minSdkVersion is ${badging.minSdkRaw ?? "missing"} (expected ${CONFIG.minSdk})`,
		);
	} else {
		notes.push(`minSdkVersion ${badging.minSdk}`);
	}

	if (badging.targetSdk === null || badging.targetSdk < CONFIG.minTargetSdk) {
		problems.push(
			`targetSdkVersion is ${badging.targetSdkRaw ?? "missing"} (expected >= ${CONFIG.minTargetSdk})`,
		);
	} else {
		notes.push(`targetSdkVersion ${badging.targetSdk}`);
	}

	const disallowed = badging.permissions.filter(
		(perm) => !ALLOWED_PERMISSION_SET.has(perm),
	);
	if (disallowed.length > 0) {
		problems.push(
			`manifest requests disallowed permission(s): ${disallowed.join(", ")}`,
		);
	} else if (badging.permissions.length > 0) {
		notes.push(
			`permission-free (only allowed ${badging.permissions.join(", ")})`,
		);
	} else {
		notes.push("permission-free (0 permissions)");
	}

	if (badging.debuggable) {
		warnings.push("APK manifest has android:debuggable=\"true\"");
	}

	return { problems, notes, warnings };
}

/** Validate `zipalign -c -P 16 -v 4 <apk>` execution result. */
export function validateZipalignResult(result) {
	const combined = `${result.stdout}\n${result.stderr}`.trim();
	const failedText = /Verification FAILED/i.test(combined);
	const succeededText = /Verification\s+succes?sful/i.test(combined);
	if (result.ok && !failedText && succeededText) {
		return {
			ok: true,
			note: "zipalign verified (4-byte entries, 16 KB page alignment for .so files)",
			problem: null,
		};
	}

	const badLines = combined
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => /\bBAD\b/.test(line));
	if (badLines.length > 0) {
		const sample = badLines.slice(0, 5).join("; ");
		const more =
			badLines.length > 5 ? ` (+${badLines.length - 5} more)` : "";
		return {
			ok: false,
			note: null,
			problem: `zipalign -c -P 16 -v 4 failed: ${sample}${more}`,
		};
	}

	const detail =
		combined
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean)
			.slice(-3)
			.join(" | ") ||
		result.error?.message ||
		`exit code ${result.status}`;
	return {
		ok: false,
		note: null,
		problem: `zipalign -c -P 16 -v 4 failed: ${detail}`,
	};
}

/** Parse `apksigner verify --verbose --print-certs <apk>` stdout. */
export function parseApksignerOutput(output) {
	const text = normalizeNewlines(output);
	const boolField = (pattern) => {
		const m = pattern.exec(text);
		return m ? m[1] === "true" : false;
	};
	const schemes = {
		v1: boolField(/^Verified using v1 scheme[^:]*:\s*(true|false)/m),
		v2: boolField(/^Verified using v2 scheme[^:]*:\s*(true|false)/m),
		v3: boolField(/^Verified using v3 scheme[^:]*:\s*(true|false)/m),
		v3_1: boolField(/^Verified using v3\.1 scheme[^:]*:\s*(true|false)/m),
		v4: boolField(/^Verified using v4 scheme[^:]*:\s*(true|false)/m),
	};
	const verifies = /^Verifies$/m.test(text);
	const doesNotVerify = /DOES NOT VERIFY/i.test(text);
	const signerCountRaw = /^Number of signers:\s*(\d+)/m.exec(text)?.[1] ?? null;
	const signerCount = signerCountRaw ? Number.parseInt(signerCountRaw, 10) : null;
	const signerSha256 =
		/^Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F]+)/m.exec(text)?.[1] ??
		null;
	const signerDn =
		/^Signer #1 certificate DN:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? null;

	return {
		verifies,
		doesNotVerify,
		schemes,
		signerCount,
		signerSha256,
		signerDn,
	};
}

/** Validate `apksigner verify --verbose --print-certs <apk>` execution result. */
export function validateApksignerResult(result) {
	const parsed = parseApksignerOutput(result.stdout);
	const combined = `${result.stdout}\n${result.stderr}`.trim();

	if (!result.ok || parsed.doesNotVerify || !parsed.verifies) {
		const errorLines = combined
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => /^(ERROR:|DOES NOT VERIFY)/i.test(line));
		const detail =
			errorLines.slice(0, 4).join(" | ") ||
			combined
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.slice(-3)
				.join(" | ") ||
			result.error?.message ||
			`exit code ${result.status}`;
		return {
			ok: false,
			parsed,
			note: null,
			problem: `APK signature verification failed: ${detail}`,
		};
	}

	const activeSchemes = [];
	if (parsed.schemes.v1) activeSchemes.push("v1");
	if (parsed.schemes.v2) activeSchemes.push("v2");
	if (parsed.schemes.v3) activeSchemes.push("v3");
	if (parsed.schemes.v3_1) activeSchemes.push("v3.1");
	if (parsed.schemes.v4) activeSchemes.push("v4");

	const hasModernScheme =
		parsed.schemes.v2 || parsed.schemes.v3 || parsed.schemes.v3_1;
	if (!hasModernScheme) {
		return {
			ok: false,
			parsed,
			note: null,
			problem: `APK signature lacks APK Signature Scheme v2/v3 (verified schemes: ${activeSchemes.join(", ") || "none"})`,
		};
	}

	const summaryParts = [activeSchemes.join("/")];
	if (parsed.signerCount !== null) {
		summaryParts.push(
			`${parsed.signerCount} signer${parsed.signerCount === 1 ? "" : "s"}`,
		);
	}
	if (parsed.signerSha256) {
		summaryParts.push(`sha256 ${parsed.signerSha256.slice(0, 16)}...`);
	}
	return {
		ok: true,
		parsed,
		note: `APK signature verified (${summaryParts.join(", ")})`,
		problem: null,
	};
}

/**
 * Inspect APK ZIP layout, ABIs, libminute92_lib.so presence, ELF 16 KB
 * PT_LOAD alignment, and uncompressed .so 16 KB ZIP offset alignment.
 */
export function verifyApkArchive(apkPath, { universal = false, log } = {}) {
	const problems = [];
	const expectedAbis = universal ? CONFIG.universalAbis : CONFIG.defaultAbis;
	const expectedAbiSet = new Set(expectedAbis);
	const foundAbis = new Set();
	const libsByAbi = new Map();
	const nativeLibraries = [];
	let fileSize = 0;

	try {
		withZipArchive(apkPath, ({ entries, readEntry, fileSize: sz }) => {
			fileSize = sz;
			const entryNames = new Set(entries.map((e) => e.name));

			if (!entryNames.has("AndroidManifest.xml")) {
				const looksLikeAab = entryNames.has("base/manifest/AndroidManifest.xml");
				problems.push(
					looksLikeAab
						? "missing root AndroidManifest.xml (file looks like an AAB, not an installable APK)"
						: "missing root AndroidManifest.xml (not a valid installable APK)",
				);
			}

			const seenNativePaths = new Set();
			const soEntries = entries.filter(
				(e) => e.name.startsWith("lib/") && e.name.endsWith(".so"),
			);

			for (const entry of soEntries) {
				if (seenNativePaths.has(entry.name)) {
					problems.push(`duplicate native library entry in APK: ${entry.name}`);
					continue;
				}
				seenNativePaths.add(entry.name);

				const parts = entry.name.split("/");
				if (parts.length !== 3 || !parts[1] || !parts[2]) {
					problems.push(`unexpected native library path layout: ${entry.name}`);
					continue;
				}
				const [, abi, libFile] = parts;
				foundAbis.add(abi);
				if (!libsByAbi.has(abi)) libsByAbi.set(abi, new Set());
				libsByAbi.get(abi).add(libFile);

				let extracted;
				try {
					extracted = readEntry(entry);
				} catch (err) {
					problems.push(`${entry.name}: failed to read from APK (${err.message})`);
					continue;
				}

				const { data, dataOffset } = extracted;
				let elf;
				try {
					elf = inspectElf(data);
				} catch (err) {
					problems.push(`${entry.name}: invalid ELF (${err.message})`);
					continue;
				}

				nativeLibraries.push({
					path: entry.name,
					abi,
					file: libFile,
					compressionMethod: entry.compressionMethod,
					dataOffset,
					elf,
				});

				const spec = ABI_ELF_SPEC[abi];
				if (spec) {
					if (elf.is64 !== spec.is64) {
						problems.push(
							`${entry.name}: ELF class is ${elf.is64 ? "64-bit" : "32-bit"} (expected ${spec.is64 ? "64-bit" : "32-bit"} for ${abi})`,
						);
					}
					if (elf.littleEndian !== spec.littleEndian) {
						problems.push(`${entry.name}: unexpected big-endian ELF for ${abi}`);
					}
					if (elf.machine !== spec.machine) {
						problems.push(
							`${entry.name}: ELF machine ${elf.machine} does not match ${abi} (${spec.machineName}=${spec.machine})`,
						);
					}
				}
				if (elf.type !== ET_DYN) {
					problems.push(
						`${entry.name}: ELF type is ${elf.type} (expected ET_DYN=${ET_DYN})`,
					);
				}

				if (elf.alignmentErrors.length > 0) {
					for (const alignErr of elf.alignmentErrors) {
						problems.push(`${entry.name}: ${alignErr}`);
					}
				} else if (elf.is64) {
					log?.ok(
						`${entry.name}: ELF64 PT_LOAD align ${elf.minAlign} bytes (16 KB compliant)`,
					);
				} else {
					log?.ok(`${entry.name}: ELF32 PT_LOAD align ${elf.minAlign} bytes`);
				}

				if (
					entry.compressionMethod === 0 &&
					dataOffset % CONFIG.pageSize !== 0
				) {
					problems.push(
						`${entry.name}: uncompressed ZIP data offset ${dataOffset} is not 16 KB (${CONFIG.pageSize}-byte) aligned`,
					);
				}
			}
		});
	} catch (err) {
		problems.push(`failed to read APK ZIP archive: ${err.message}`);
		return { problems, foundAbis, nativeLibraries, fileSize };
	}

	const missingAbis = expectedAbis.filter((abi) => !foundAbis.has(abi));
	const unexpectedAbis = [...foundAbis]
		.filter((abi) => !expectedAbiSet.has(abi))
		.sort();

	if (missingAbis.length > 0) {
		problems.push(
			`APK is missing native libraries for ABI(s): ${missingAbis.join(", ")}`,
		);
	}
	if (unexpectedAbis.length > 0) {
		const mode = universal ? "--universal" : "arm64-only";
		problems.push(
			`${mode} APK contains unexpected ABI(s): ${unexpectedAbis.join(", ")} (expected ${expectedAbis.join(", ")})`,
		);
	}
	if (missingAbis.length === 0 && unexpectedAbis.length === 0) {
		log?.ok(`ABIs match expected set: ${expectedAbis.join(", ")}`);
	}

	for (const abi of expectedAbis) {
		const libs = libsByAbi.get(abi);
		if (!libs?.has(CONFIG.appLibrary)) {
			problems.push(
				`missing required app library lib/${abi}/${CONFIG.appLibrary}`,
			);
		}
	}
	if (expectedAbis.every((abi) => libsByAbi.get(abi)?.has(CONFIG.appLibrary))) {
		log?.ok(
			`app library ${CONFIG.appLibrary} present for ${expectedAbis.join(", ")}`,
		);
	}

	return { problems, foundAbis, nativeLibraries, fileSize };
}

function createConsoleLogger() {
	return {
		ok: (msg) => console.log(`ok   ${msg}`),
		info: (msg) => console.log(`info ${msg}`),
		warn: (msg) => console.warn(`warn ${msg}`),
	};
}

/**
 * Run all verification checks against a single installable APK.
 */
export function verifyApk(
	apkPath,
	{
		universal = false,
		env = process.env,
		platform = process.platform,
		log = createConsoleLogger(),
	} = {},
) {
	const problems = [];
	const warnings = [];
	const resolvedApk = resolve(apkPath);

	if (!existsSync(resolvedApk)) {
		problems.push(`APK file does not exist: ${apkPath}`);
		return { ok: false, problems, warnings };
	}
	const stats = statSync(resolvedApk);
	if (!stats.isFile()) {
		problems.push(`APK path is not a regular file: ${apkPath}`);
		return { ok: false, problems, warnings };
	}
	if (stats.size === 0) {
		problems.push(`APK file is empty: ${apkPath}`);
		return { ok: false, problems, warnings };
	}

	log.info(
		`checking ${apkPath} (${(stats.size / (1024 * 1024)).toFixed(2)} MB, mode: ${universal ? "universal" : "arm64-v8a"})`,
	);

	// 1-3: ZIP structure, ABIs, libminute92_lib.so, 16 KB ELF + ZIP offset alignment.
	const archiveResult = verifyApkArchive(resolvedApk, { universal, log });
	problems.push(...archiveResult.problems);

	// 4-6: Android SDK build-tools checks (aapt2, zipalign, apksigner).
	const { sdkRoot, source: sdkSource } = resolveSdkRoot(env);
	if (!sdkRoot) {
		problems.push(
			"ANDROID_HOME (or ANDROID_SDK_ROOT) is not set; cannot locate Android SDK build-tools (aapt2, zipalign, apksigner)",
		);
		return { ok: false, problems, warnings };
	}

	const aapt2 = findBuildTool("aapt2", { env, platform });
	const zipalign = findBuildTool("zipalign", { env, platform });
	const apksigner = findBuildTool("apksigner", { env, platform });

	const foundVersions = [
		...new Set([aapt2?.version, zipalign?.version, apksigner?.version].filter(Boolean)),
	];
	if (foundVersions.length > 0) {
		log.info(
			`using Android SDK build-tools ${foundVersions.join(", ")} from ${sdkSource}`,
		);
	}

	// 4: Manifest verification via aapt2.
	if (!aapt2) {
		problems.push(
			`aapt2 not found under ${join(sdkRoot, "build-tools")} (${sdkSource})`,
		);
	} else {
		const aaptRes = execTool(aapt2.path, ["dump", "badging", resolvedApk], {
			env,
			platform,
		});
		if (!aaptRes.ok) {
			const detail =
				aaptRes.stderr.trim() ||
				aaptRes.stdout.trim() ||
				aaptRes.error?.message ||
				`exit code ${aaptRes.status}`;
			problems.push(`aapt2 dump badging failed: ${detail}`);
		} else {
			const badging = parseAapt2Badging(aaptRes.stdout);
			// Some versions of aapt2 omit the minimum from their summary.
			// Query the packaged manifest directly. Fail closed if neither
			// tool can report the version, or if the manifest is malformed.
			if (badging.minSdkRaw === null) {
				const analyzer = join(sdkRoot, "cmdline-tools", "latest", "bin",
					platform === "win32" ? "apkanalyzer.bat" : "apkanalyzer");
				if (existsSync(analyzer)) {
					const result = execTool(analyzer, ["manifest", "min-sdk", resolvedApk], {env, platform});
					const value = result.stdout?.trim();
					if (result.status === 0 && /^\d+$/.test(value)) {
						log.info("Read minSdkVersion from apkanalyzer");
						badging.minSdkRaw = value;
						badging.minSdk = Number(value);
					}
				}
			}
			const manifestCheck = validateManifest(badging);
			for (const note of manifestCheck.notes) log.ok(note);
			for (const warn of manifestCheck.warnings) {
				warnings.push(warn);
				log.warn(warn);
			}
			problems.push(...manifestCheck.problems);
		}
	}

	// 5: 16 KB zipalign verification.
	if (!zipalign) {
		problems.push(
			`zipalign not found under ${join(sdkRoot, "build-tools")} (${sdkSource})`,
		);
	} else {
		const zipalignRes = execTool(
			zipalign.path,
			["-c", "-P", "16", "-v", "4", resolvedApk],
			{ env, platform },
		);
		const check = validateZipalignResult(zipalignRes);
		if (check.ok) log.ok(check.note);
		else problems.push(check.problem);
	}

	// 6: APK signing verification.
	if (!apksigner) {
		problems.push(
			`apksigner not found under ${join(sdkRoot, "build-tools")} (${sdkSource})`,
		);
	} else {
		const signerRes = execTool(
			apksigner.path,
			["verify", "--verbose", "--print-certs", resolvedApk],
			{ env, platform },
		);
		const check = validateApksignerResult(signerRes);
		if (check.ok) log.ok(check.note);
		else problems.push(check.problem);
	}

	return { ok: problems.length === 0, problems, warnings };
}

export function main(argv = process.argv.slice(2)) {
	const parsed = parseArgs(argv);
	if (parsed.help) {
		console.log(USAGE);
		return 0;
	}
	if (parsed.error) {
		console.error(`Error: ${parsed.error}\n\n${USAGE}`);
		return 1;
	}

	const result = verifyApk(parsed.apkPath, { universal: parsed.universal });
	if (!result.ok) {
		console.error(
			`\nAndroid APK verification failed:\n- ${result.problems.join("\n- ")}`,
		);
		return 1;
	}

	console.log("\nAndroid APK verification passed.");
	return 0;
}

function isMainModule() {
	if (!process.argv[1]) return false;
	try {
		return (
			realpathSync(process.argv[1]) ===
			realpathSync(fileURLToPath(import.meta.url))
		);
	} catch {
		return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
	}
}

if (isMainModule()) {
	process.exit(main());
}
