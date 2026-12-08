const fs = require('fs');
const { removeBackground } = require('@imgly/background-removal-node');

(async () => {
  try {
    const [, , inPath, outPath] = process.argv;
    const inputBuf = fs.readFileSync(inPath);
    const blob = new Blob([inputBuf], { type: 'image/png' });
    const resultBlob = await removeBackground(blob);
    const outBuf = Buffer.from(await resultBlob.arrayBuffer());
    fs.writeFileSync(outPath, outBuf);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();