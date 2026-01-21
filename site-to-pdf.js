#!/usr/bin/env node
/**
 * site-to-pdf.js
 * Génère un PDF d'une ou plusieurs routes d'un site public en utilisant Puppeteer.
 *
 * Usage examples:
 *  node site-to-pdf.js --url "https://green-haven-forge.lovable.app" --routes "/" --out site.pdf
 *  node site-to-pdf.js --url "https://green-haven-forge.lovable.app" --routes "/, /services, /contact" --out full-site.pdf
 *
 * Dépendances: puppeteer, pdf-lib
 *   npm install puppeteer pdf-lib
 *
 * Options:
 *   --url    : base URL (obligatoire si tu ne sers pas un build local)
 *   --routes : liste de routes séparées par des virgules (ex: "/, /services")
 *   --out    : nom du fichier PDF final (defaut: site.pdf)
 *   --format : A4, Letter (default A4)
 *   --landscape : true|false (default false)
 *   --wait-for  : (optionnel) sélecteur CSS à attendre avant rendu (ex: "#app")
 */
const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const puppeteer = require('puppeteer');

const argv = process.argv.slice(2);
function getArg(name, def) {
  const i = argv.indexOf(name);
  return i === -1 ? def : argv[i + 1];
}
const baseUrl = getArg('--url', null);
const routesArg = getArg('--routes', '/');
const outFile = getArg('--out', 'site.pdf');
const format = getArg('--format', 'A4');
const landscape = (getArg('--landscape', 'false') === 'true');
const waitFor = getArg('--wait-for', null);

if (!baseUrl) {
  console.error('Erreur: --url est requis (ex: --url "https://example.com")');
  process.exit(1);
}

const routes = routesArg.split(',').map(r => r.trim()).filter(Boolean);

(async () => {
  try {
    const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    // Empêche site de bloquer l'impression CSS (si nécessaire)
    await page.setBypassCSP(true);

    const tmpPdfs = [];

    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      const url = baseUrl.replace(/\/$/, '') + (route === '/' ? '/' : route);
      console.log(`Visite: ${url}`);
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
      if (waitFor) {
        console.log(`Attente du sélecteur ${waitFor} ...`);
        await page.waitForSelector(waitFor, { timeout: 30000 });
      } else {
        // petit délai pour que les animations/chargement lazy finissent
        await page.waitForTimeout(800);
      }

      // Option: appliquer media=print pour forcer style d'impression
      await page.emulateMediaType('print');

      const outTmp = path.join(process.cwd(), `__site_pdf_part_${i + 1}.pdf`);
      await page.pdf({
        path: outTmp,
        format,
        printBackground: true,
        landscape,
        margin: { top: '18mm', bottom: '18mm', left: '12mm', right: '12mm' },
      });
      console.log(`Page rendue -> ${outTmp}`);
      tmpPdfs.push(outTmp);
    }

    await browser.close();

    // Si plusieurs PDFs, on les fusionne en un seul
    if (tmpPdfs.length === 1) {
      fs.renameSync(tmpPdfs[0], path.join(process.cwd(), outFile));
      console.log(`PDF final créé: ${outFile}`);
    } else {
      console.log('Fusion des pages en un seul PDF...');
      const mergedPdf = await PDFDocument.create();
      for (const p of tmpPdfs) {
        const bytes = fs.readFileSync(p);
        const pdf = await PDFDocument.load(bytes);
        const copied = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
        copied.forEach(page => mergedPdf.addPage(page));
      }
      const mergedBytes = await mergedPdf.save();
      fs.writeFileSync(path.join(process.cwd(), outFile), mergedBytes);
      // supprimer temporaires
      tmpPdfs.forEach(p => fs.unlinkSync(p));
      console.log(`PDF fusionné créé: ${outFile}`);
    }
    process.exit(0);
  } catch (err) {
    console.error('Erreur:', err);
    process.exit(1);
  }
})();