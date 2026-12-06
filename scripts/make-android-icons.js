/* global __dirname, Buffer */
/* Genera los recursos nativos de Android desde los PNG de marca. */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const RES = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
const IMAGES = path.join(__dirname, '..', 'assets', 'images');

const DENSITIES = {
  mdpi: { launcher: 48, adaptive: 108, splash: 288 },
  hdpi: { launcher: 72, adaptive: 162, splash: 432 },
  xhdpi: { launcher: 96, adaptive: 216, splash: 576 },
  xxhdpi: { launcher: 144, adaptive: 324, splash: 864 },
  xxxhdpi: { launcher: 192, adaptive: 432, splash: 1152 },
};

async function main() {
  const icon = path.join(IMAGES, 'icon.png');
  const background = path.join(IMAGES, 'android-icon-background.png');
  const foreground = path.join(IMAGES, 'android-icon-foreground.png');
  const monochrome = path.join(IMAGES, 'android-icon-monochrome.png');
  const splash = path.join(IMAGES, 'splash-icon.png');

  for (const [density, sizes] of Object.entries(DENSITIES)) {
    const dir = path.join(RES, `mipmap-${density}`);
    const launcherSize = sizes.launcher;
    const radius = launcherSize / 2;

    await sharp(icon)
      .resize(launcherSize, launcherSize)
      .webp({ quality: 92 })
      .toFile(path.join(dir, 'ic_launcher.webp'));

    const mask = Buffer.from(
      `<svg width="${launcherSize}" height="${launcherSize}"><circle cx="${radius}" cy="${radius}" r="${radius}" fill="#fff"/></svg>`,
    );
    await sharp(icon)
      .resize(launcherSize, launcherSize)
      .composite([{ input: mask, blend: 'dest-in' }])
      .webp({ quality: 92 })
      .toFile(path.join(dir, 'ic_launcher_round.webp'));

    await sharp(background)
      .resize(sizes.adaptive, sizes.adaptive)
      .webp({ quality: 92 })
      .toFile(path.join(dir, 'ic_launcher_background.webp'));
    await sharp(foreground)
      .resize(sizes.adaptive, sizes.adaptive)
      .webp({ quality: 92 })
      .toFile(path.join(dir, 'ic_launcher_foreground.webp'));
    await sharp(monochrome)
      .resize(sizes.adaptive, sizes.adaptive)
      .webp({ quality: 92 })
      .toFile(path.join(dir, 'ic_launcher_monochrome.webp'));

    await sharp(splash)
      .resize(sizes.splash, sizes.splash)
      .png()
      .toFile(path.join(RES, `drawable-${density}`, 'splashscreen_logo.png'));
  }

  const strings = path.join(RES, 'values', 'strings.xml');
  let text = fs.readFileSync(strings, 'utf8');
  text = text.replace(/<string name="app_name">.*?<\/string>/, '<string name="app_name">Zafiro POS</string>');
  text = text.replace(
    /<string name="expo_system_ui_user_interface_style" translatable="false">.*?<\/string>/,
    '<string name="expo_system_ui_user_interface_style" translatable="false">automatic</string>',
  );
  fs.writeFileSync(strings, text);

  const colors = path.join(RES, 'values', 'colors.xml');
  let colorText = fs.readFileSync(colors, 'utf8');
  colorText = colorText.replace(
    /<color name="splashscreen_background">.*?<\/color>/,
    '<color name="splashscreen_background">#0F52BA</color>',
  );
  colorText = colorText.replace(
    /<color name="iconBackground">.*?<\/color>/,
    '<color name="iconBackground">#0F52BA</color>',
  );
  colorText = colorText.replace(
    /<color name="colorPrimary">.*?<\/color>/,
    '<color name="colorPrimary">#0F52BA</color>',
  );
  fs.writeFileSync(colors, colorText);

  console.log('Recursos Android actualizados.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
