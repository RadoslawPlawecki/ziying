/* A source link is a web address (link() in checks.py has the same rule). One stored by an earlier version may be something else: it
   is shown as text, never as a link. */
export const isWebAddress = (text: string) => /^https?:\/\//i.test(text.trim())
export const NO_WEB_ADDRESS = 'Start the link with http:// or https://'
