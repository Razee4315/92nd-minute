// Keep the existing package for public builds and give local testers
// a separate application with its own data directory.
export const firstTouch = process.env.M92_FIRST_TOUCH === '1'
export const packageId = firstTouch ? 'app.minute92.firsttouch' : 'app.minute92.game'
