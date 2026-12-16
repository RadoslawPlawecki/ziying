/** Key caps as the user's system writes them. */
const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
export const KEY_SUBMIT = mac ? '⌘↵' : 'Ctrl+Enter'
export const KEY_SUBMIT_ANOTHER = mac ? '⇧⌘↵' : 'Ctrl+Shift+Enter'
