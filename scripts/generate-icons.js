const fs = require('fs');
const path = require('path');

// 创建一个简单的 SVG 图标，然后转换为 PNG
// 由于 Node.js 环境没有 Canvas，我们创建一个简单的 SVG 文件
// 你可以用浏览器打开并截图，或者我提供一个 base64 编码的 PNG

// 生成一个简单的 Flow 风格图标（书籍/流动的设计）
const generateIconSVG = (size) => {
  const padding = size * 0.1;
  const innerSize = size - (padding * 2);
  const cornerRadius = size * 0.2;

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="grad${size}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#667eea;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#764ba2;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${cornerRadius}" fill="url(#grad${size})"/>
  <text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size * 0.5}" font-weight="bold" fill="white">F</text>
</svg>`;
};

// 生成 maskable 版本（有安全边距）
const generateMaskableSVG = (size) => {
  const padding = size * 0.2; // maskable 图标需要更多的安全边距
  const innerSize = size - (padding * 2);

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="maskGrad${size}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#667eea;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#764ba2;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#maskGrad${size})"/>
  <text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size * 0.4}" font-weight="bold" fill="white">F</text>
</svg>`;
};

const iconsDir = path.join(__dirname, '../apps/reader/public/icons');

// 保存 SVG 文件（可以用浏览器打开并另存为 PNG）
fs.writeFileSync(path.join(iconsDir, 'icon-192.svg'), generateIconSVG(192));
fs.writeFileSync(path.join(iconsDir, 'icon-512.svg'), generateIconSVG(512));
fs.writeFileSync(path.join(iconsDir, 'icon-maskable-192.svg'), generateMaskableSVG(192));
fs.writeFileSync(path.join(iconsDir, 'icon-maskable-512.svg'), generateMaskableSVG(512));

console.log('SVG icons generated!');
console.log('Please open these SVG files in browser and save as PNG:');
console.log('- icon-192.svg -> 192.png');
console.log('- icon-512.svg -> 512.png');
console.log('- icon-maskable-192.svg -> maskable-192.png');
console.log('- icon-maskable-512.svg -> maskable-512.png');
