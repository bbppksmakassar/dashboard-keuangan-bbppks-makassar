// Memperbarui history.json dari berkas Realisasi Belanja Satker Per Jenis Belanja.pdf
// dan Indikator Pelaksanaan Anggaran Satker.pdf.
// Dijalankan oleh GitHub Actions (lihat .github/workflows/update-history.yml) dari root repo:
//   npm install pdfjs-dist@3.11.174 --no-save && node scripts/update-history.mjs
// Parser dan fungsi snapshot diambil langsung dari index.html supaya hasilnya identik dengan dashboard.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";
import vm from "vm";

const root = process.cwd();
const html = readFileSync(join(root, "index.html"), "utf8");
// Pilih blok <script> utama (yang memuat penanda state), bukan skrip kecil lain seperti skrip layar loading.
const MARK = "/* ---------- state ---------- */";
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((t) => t.includes(MARK));
if (!script) throw new Error("Blok <script> utama (dengan penanda state) tidak ditemukan di index.html");
const code = script.slice(0, script.indexOf(MARK));

const mod = await import(pathToFileURL(join(root, "node_modules/pdfjs-dist/legacy/build/pdf.js")).href);
const pdfjsLib = mod.default || mod;
pdfjsLib.GlobalWorkerOptions.workerSrc = join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.js");

const sb = {
  pdfjsLib, console, window: {},
  Chart: { register() {}, defaults: { font: {}, plugins: { tooltip: {} } } },
  setInterval() {}, setTimeout() {},
  document: { getElementById: () => null }, localStorage: { getItem: () => null, setItem() {} },
};
vm.createContext(sb);
vm.runInContext(code, sb);
pdfjsLib.GlobalWorkerOptions.workerSrc = join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.js");

const asFile = (path) => {
  const b = readFileSync(path);
  return { name: path, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

const histPath = join(root, "history.json");
let hist = { realisasi: {}, ikpa: {} };
if (existsSync(histPath)) {
  try { const j = JSON.parse(readFileSync(histPath, "utf8")); hist = { realisasi: j.realisasi || {}, ikpa: j.ikpa || {} }; } catch (e) {}
}

// Cari berkas menurut nama; huruf besar/kecil diabaikan.
function findPdf(candidates) {
  const files = readdirSync(root);
  for (const c of candidates) {
    const hit = files.find(f => f.toLowerCase() === c.toLowerCase());
    if (hit) return join(root, hit);
  }
  return null;
}
const realisasiPath = findPdf(["Realisasi Belanja Satker Per Jenis Belanja.pdf"]);
const ikpaPath = findPdf(["Indikator Pelaksanaan Anggaran Satker.pdf"]);

if (realisasiPath) {
  const t = await sb.parseRealisasiPdf(asFile(realisasiPath));
  const iso = sb.idDateToIso(t.printedDate);
  if (iso) { hist.realisasi[iso] = sb.buildRealisasiSnapshot(t); console.log("realisasi:", iso); }
  else console.warn("Tanggal cetak realisasi tidak terbaca, dilewati:", t.printedDate);
}
if (ikpaPath) {
  const { records, printedDate } = await sb.parseIkpaPdf(asFile(ikpaPath));
  const iso = sb.idDateToIso(printedDate);
  if (iso) { hist.ikpa[iso] = sb.buildIkpaSnapshot(records); console.log("ikpa:", iso); }
  else console.warn("Tanggal cetak ikpa tidak terbaca, dilewati:", printedDate);
}

// Simpan hanya tanggal data terbaru + snapshot sebelumnya (hari kerja sebelumnya).
sb.pruneHistoryDates(hist.realisasi);
sb.pruneHistoryDates(hist.ikpa);
writeFileSync(histPath, JSON.stringify(hist) + "\n");
console.log("history.json diperbarui. Tanggal realisasi:", Object.keys(hist.realisasi), "ikpa:", Object.keys(hist.ikpa));
