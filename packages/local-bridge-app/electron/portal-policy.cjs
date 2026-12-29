/** Decides what the portal window may open. Pure functions, so the rules are easy to test. */
// DingTalk sign-in is a full-page redirect that returns to the portal.
const SIGN_IN_HOSTS = ['login.dingtalk.com', 'login-g.dingtalk.com', 'oapi.dingtalk.com'];
function parse(value) { try { return new URL(value); } catch { return null; } }

/** 'inside' stays in the window, 'external' goes to the user's browser, 'deny' does nothing. */
function navigationTarget(value, portalOrigin) {
  const url = parse(value);
  if (!url) return 'deny';
  if (url.origin === portalOrigin) return 'inside';
  if (url.protocol === 'https:' && SIGN_IN_HOSTS.includes(url.hostname)) return 'inside';
  return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? 'external' : 'deny';
}
/** Links that open a new window. Portal pages and generated files need the signed-in session. */
function popupTarget(value, portalOrigin) {
  const url = parse(value);
  if (!url) return 'deny';
  // URL.origin of a blob: address is the origin of the page that made it.
  if (url.origin === portalOrigin) return 'inside';
  return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? 'external' : 'deny';
}
/** Native actions answer only the portal page itself: no frames, no sign-in pages, no other sites. */
function isTrustedSender(event, portalOrigin) {
  const frame = event.senderFrame;
  return Boolean(frame && frame === event.sender.mainFrame && parse(frame.url)?.origin === portalOrigin);
}
const PERMISSIONS = ['clipboard-sanitized-write', 'clipboard-read', 'notifications', 'fullscreen'];
function isPermissionAllowed(permission, requestingUrl, portalOrigin) {
  return PERMISSIONS.includes(permission) && parse(requestingUrl)?.origin === portalOrigin;
}
module.exports = { navigationTarget, popupTarget, isTrustedSender, isPermissionAllowed };
