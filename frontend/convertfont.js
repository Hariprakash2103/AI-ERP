const fs = require("fs");
const path = require("path");

const fontPath = path.join(__dirname, "src/assets/fonts/NotoSansTamil-Regular.ttf");
const outputPath = path.join(__dirname, "src/assets/fonts/font-base64.ts");

const font = fs.readFileSync(fontPath);
const base64 = font.toString("base64");

const content = `
export const NotoSansTamilBase64 = \`
${base64}
\`;
`;

fs.writeFileSync(outputPath, content.trim());

console.log("✅ Font converted successfully");