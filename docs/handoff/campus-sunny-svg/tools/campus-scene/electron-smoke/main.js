// Chromium 108 / Electron 22.3.27 smoke test for the standalone campus SVG.
// This is a test harness only; the SVG itself has no script or dependency.
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const svgPath = process.env.CAMPUS_SVG;
const pngPath = process.env.CAMPUS_PNG;
const reportPath = process.env.CAMPUS_REPORT;
const scale = Number(process.env.CAMPUS_SCALE || 1);

app.commandLine.appendSwitch("disable-gpu");
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const report = {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    svgLoaded: false,
    screenshot: false,
    errors: [],
  };
  try {
    const win = new BrowserWindow({
      width: 1086,
      height: 1448,
      useContentSize: true,
      show: false,
      frame: false,
      resizable: false,
      backgroundColor: "#ffffff",
      webPreferences: {
        offscreen: false,
        backgroundThrottling: false,
        javascript: true, // needed only for this harness's DOM readback
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    win.webContents.on("console-message", (_e, level, message) => {
      if (level >= 2) report.errors.push(message);
    });
    win.webContents.on("did-fail-load", (_e, code, desc) => {
      report.errors.push(`did-fail-load ${code}: ${desc}`);
    });
    await win.loadURL(pathToFileURL(svgPath).href);
    await new Promise((r) => setTimeout(r, 350));

    report.svgLoaded = true;
    report.userAgent = await win.webContents.executeJavaScript("navigator.userAgent");
    report.dom = await win.webContents.executeJavaScript(
      `(() => {
        const svg = document.documentElement;
        const groups = Array.from(svg.children).filter(n => n.tagName.toLowerCase() === 'g');
        const bbox = svg.getBoundingClientRect();
        return {
          rootTag: svg.tagName,
          viewBox: svg.getAttribute('viewBox'),
          width: svg.getAttribute('width'),
          height: svg.getAttribute('height'),
          renderedWidth: bbox.width,
          renderedHeight: bbox.height,
          topLevelGroups: groups.map(g => g.id),
          pathCount: svg.querySelectorAll('path').length,
          clipPathCount: svg.querySelectorAll('clipPath').length,
          gradientCount: svg.querySelectorAll('linearGradient').length,
          imageCount: svg.querySelectorAll('image').length,
          scriptCount: svg.querySelectorAll('script').length,
          foreignObjectCount: svg.querySelectorAll('foreignObject').length,
          textCount: svg.querySelectorAll('text').length,
          filterCount: svg.querySelectorAll('filter').length,
          styleElementCount: svg.querySelectorAll('style').length,
          weatherChildren: document.querySelector('#weather-effects') ? document.querySelector('#weather-effects').children.length : -1,
        };
      })()`
    );
    win.setContentSize(1086, 1448);
    await new Promise((r) => setTimeout(r, 250));
    let image = await win.webContents.capturePage();
    if (scale !== 1) image = image.resize({ width: Math.round(1086 * scale), height: Math.round(1448 * scale), quality: "best" });
    fs.writeFileSync(pngPath, image.toPNG());
    report.screenshot = true;
    const size = image.getSize();
    report.image = { width: size.width, height: size.height, bytes: fs.statSync(pngPath).size };
    console.log("CAMPUS_SMOKE_OK " + JSON.stringify(report));
  } catch (err) {
    report.errors.push(String(err && err.stack ? err.stack : err));
    console.error("CAMPUS_SMOKE_FAIL " + JSON.stringify(report));
    process.exitCode = 1;
  } finally {
    if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    app.quit();
  }
});
