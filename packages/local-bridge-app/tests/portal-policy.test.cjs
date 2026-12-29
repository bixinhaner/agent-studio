const test = require('node:test');
const assert = require('node:assert/strict');
const { navigationTarget, popupTarget, isTrustedSender, isPermissionAllowed } = require('../electron/portal-policy.cjs');
const portal = 'https://bailey.baicells.com';

test('only the portal and DingTalk sign-in load in the main window', () => {
  for (const [url, target] of [
    [`${portal}/login?code=1`, 'inside'], ['https://login.dingtalk.com/oauth2/auth?x=1', 'inside'],
    ['https://example.com/', 'external'], ['http://bailey.baicells.com/', 'external'], ['https://bailey.baicells.com.evil.com/', 'external'], ['https://evil.dingtalk.com/', 'external'],
    ['file:///etc/passwd', 'deny'], ['javascript:alert(1)', 'deny'], ['agent-studio://connect?code=AAAAAAAA', 'deny'], ['smb://host/share', 'deny'], ['not a url', 'deny']
  ]) assert.equal(navigationTarget(url, portal), target, url);
});
test('popups keep portal pages and generated files, and send other links to the browser', () => {
  assert.equal(popupTarget(`${portal}/share/1`, portal), 'inside');
  assert.equal(popupTarget(`blob:${portal}/1234`, portal), 'inside');
  assert.equal(popupTarget('https://login.dingtalk.com/', portal), 'external');
  assert.equal(popupTarget('blob:https://evil.com/1', portal), 'deny');
  assert.equal(popupTarget('about:blank', portal), 'deny');
});
test('native actions answer only the portal main frame', () => {
  const frame = url => ({ url });
  const main = frame(`${portal}/`);
  assert.equal(isTrustedSender({ senderFrame: main, sender: { mainFrame: main } }, portal), true);
  assert.equal(isTrustedSender({ senderFrame: frame(`${portal}/`), sender: { mainFrame: main } }, portal), false);
  const dingtalk = frame('https://login.dingtalk.com/');
  assert.equal(isTrustedSender({ senderFrame: dingtalk, sender: { mainFrame: dingtalk } }, portal), false);
  assert.equal(isTrustedSender({ senderFrame: null, sender: { mainFrame: main } }, portal), false);
});
test('only basic permissions are granted, and only to the portal', () => {
  assert.equal(isPermissionAllowed('notifications', portal, portal), true);
  assert.equal(isPermissionAllowed('notifications', 'https://example.com', portal), false);
  for (const permission of ['media', 'geolocation', 'openExternal', 'hid']) assert.equal(isPermissionAllowed(permission, portal, portal), false);
});
