// Liest QR-Codes auf Rechnungen. `dir` ist die Richtung ihrer oberen Kante, so liegt auch die Schrift. Eigener Worker, weil die Seite selbst kein WebAssembly ausführen darf.
importScripts('vendor/zxing/reader.js');
const { prepareZXingModule, readBarcodes } = self.ZXingWASM;
prepareZXingModule({ overrides: { locateFile: (name) => new URL(`vendor/zxing/${name}`, self.location.href).href } });

self.onmessage = async ({ data: image }) => {
  try {
    const found = await readBarcodes(image, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 4 });
    self.postMessage({ codes: found.map(({ text, position: { topLeft: a, topRight: b } }) => ({ text, dir: [b.x - a.x, b.y - a.y] })) });
  } catch (e) { self.postMessage({ error: String(e) }); }
};
