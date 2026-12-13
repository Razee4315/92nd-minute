import {ball,smooth} from './play'
export const crush = (t: number) => 0.067 * (1 - smooth(Math.abs(t) / 0.009))
export const strike = ball(0).p
