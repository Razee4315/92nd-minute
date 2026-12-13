// Standard browser gamepad mapping. Buttons are edge-triggered so that
// holding shoot through a change of phase never starts another kick.
let previous: boolean[] = []
export function controller() {
  const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
  const current = pad ? pad.buttons.map((b) => b.pressed) : []
  const old = previous
  previous = current
  const axis = (n: number) => {
    const value = pad?.axes[n] ?? 0
    return (Math.sign(value) * Math.max(0, Math.abs(value) - 0.17)) / 0.83
  }
  return {
    connected: !!pad,
    forward: -axis(1) + Number(!!current[12]) - Number(!!current[13]),
    right: axis(0) + Number(!!current[15]) - Number(!!current[14]),
    sprint: !!current[7],
    press: (i: number) => !!current[i] && !old[i],
    release: (i: number) => !current[i] && !!old[i],
  }
}
