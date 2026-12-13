#!/usr/bin/env node
/* eslint-disable */
// 根据 NEXT_PUBLIC_SITE_NAME 动态生成 manifest.json

const fs = require('fs');
const path = require('path');

// 获取项目根目录
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const manifestPath = path.join(publicDir, 'manifest.json');

// 从环境变量获取站点名称
const rawSiteName = process.env.NEXT_PUBLIC_SITE_NAME;
const siteName = !rawSiteName || /^(SamTV|MoonTVPlus)$/i.test(rawSiteName.trim()) ? '4UTV' : rawSiteName;

// manifest.json 模板
// Apple 状态栏等配置应写在 HTML meta（layout appleWebApp），非标准 manifest 字段浏览器会忽略
const manifestTemplate = {
  name: siteName,
  short_name: siteName,
  description: '影视聚合',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#000000',
  icons: [
    {
      src: '/icons/4utv-192.png',
      sizes: '192x192',
      type: 'image/png',
    },
    {
      src: '/icons/4utv-256.png',
      sizes: '256x256',
      type: 'image/png',
    },
    {
      src: '/icons/4utv-384.png',
      sizes: '384x384',
      type: 'image/png',
    },
    {
      src: '/icons/4utv-512.png',
      sizes: '512x512',
      type: 'image/png',
    },
  ],
};

async function generate() {
  // 确保 public 目录存在
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // Generate consistent site and PWA icons from the artwork, using existing sharp dependency.
  const sharp = require('sharp');
  const logo = Buffer.from(fs.readFileSync(path.join(__dirname, 'assets', '4utv-logo.webp.b64'), 'utf8').trim(), 'base64');
  await Promise.all([192, 256, 384, 512].map(size => sharp(logo).resize(size, size).png().toFile(path.join(publicDir, 'icons', `4utv-${size}.png`))));

  // 写入 manifest.json
  fs.writeFileSync(manifestPath, JSON.stringify(manifestTemplate, null, 2));
  console.log(`✅ Generated manifest.json with site name: ${siteName}`);
}

generate().catch((error) => {
  console.error('❌ Error generating manifest.json:', error);
  process.exit(1);
});
