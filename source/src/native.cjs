// macOS file sharing: 'copy' puts files on the clipboard, 'airdrop' opens the AirDrop picker.
module.exports = (what, files) => {
  const k = require('koffi'), lib = k.load('/usr/lib/libobjc.A.dylib');
  const cls = lib.func('void *objc_getClass(const char *name)'), sel = lib.func('void *sel_registerName(const char *name)');
  const P = lib.func('objc_msgSend', 'void *', ['void *', 'void *']), PP = lib.func('objc_msgSend', 'void *', ['void *', 'void *', 'void *']), PS = lib.func('objc_msgSend', 'void *', ['void *', 'void *', 'const char *']), B = lib.func('objc_msgSend', 'bool', ['void *', 'void *', 'void *']);
  const ns = t => PS(cls('NSString'), sel('stringWithUTF8String:'), t), arr = P(cls('NSMutableArray'), sel('array'));
  for (const f of files) PP(arr, sel('addObject:'), PP(cls('NSURL'), sel('fileURLWithPath:'), ns(f)));
  if (what === 'copy') { const pb = P(cls('NSPasteboard'), sel('generalPasteboard')); P(pb, sel('clearContents')); if (!B(pb, sel('writeObjects:'), arr)) throw new Error('copy failed'); return; }
  const s = P(PP(cls('NSSharingService'), sel('sharingServiceNamed:'), ns('com.apple.share.AirDrop.send')), sel('retain'));
  if (!s || !B(s, sel('canPerformWithItems:'), arr)) throw new Error('AirDrop unavailable');
  require('electron').app.focus({ steal: true }); PP(s, sel('performWithItems:'), arr);
};
