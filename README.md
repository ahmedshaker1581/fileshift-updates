# FileShift

برنامج واحد للتعامل مع الملفات على الماك والويندوز: تحويل، أدوات صور وفيديو وصوت وPDF، مونتاج، تفريغ كلام، ترجمة، ومحرر Word وExcel وPowerPoint. مجاني ومفتوح المصدر.

- **التنزيل (ويندوز وماك):** من صفحة [Releases](https://github.com/ahmedshaker1581/fileshift-updates/releases/latest).
- **الكود:** في مجلد [`source`](source)، برخصة [AGPL-3.0](LICENSE).
- **التحديث التلقائي:** البرنامج يقرأ `latest.json` من هنا، وينزّل التحديث ويطبّقه عند إعادة التشغيل.
- **ما الجديد:** في [CHANGELOG.md](CHANGELOG.md).

برمجة وتطوير: Ahmed Shaker

---

## License and source

FileShift is free software, © 2026 Ahmed Shaker, under the [GNU AGPL v3 or later](LICENSE), without any warranty. The full readable source of the current version is in [`source`](source). `npm install` there brings the libraries named in `package.json`; the bundled ones are also in `code/*.tar.gz` under `vendor`. The packages up to 2.0.2 contain a minified form of this source.

Main parts made by others, each under its own license:

| Part | License | Source |
|---|---|---|
| MuPDF | AGPL-3.0 | https://github.com/ArtifexSoftware/mupdf |
| ONLYOFFICE Docs and filex-office-editor | AGPL-3.0 | see [`office`](office) |
| FFmpeg, run as a separate program (macOS 6.0, Windows 6.1.1 essentials build from gyan.dev) | GPL | https://ffmpeg.org/releases/ · https://www.gyan.dev/ffmpeg/builds/ |
| LibreOffice (WebAssembly converter) | MPL-2.0 | https://www.npmjs.com/package/@matbee/libreoffice-converter |
| Electron, sharp, Tesseract.js, whisper.cpp, llama.cpp and other npm packages | MIT, Apache-2.0, LGPL and similar | in each package |

The app downloads speech and translation models only when asked to. NLLB-200 is licensed for non-commercial use only (CC-BY-NC-4.0).
