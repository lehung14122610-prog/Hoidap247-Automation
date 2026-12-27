/**
 * BUILD SCRIPT — Hoidap247 Automation Extension v2.0
 * 
 * Obfuscate JS files trước khi publish để bảo vệ source code.
 * 
 * Cách dùng:
 *   1. cd extension
 *   2. npm install javascript-obfuscator (lần đầu)
 *   3. node build.js
 * 
 * Output: dist/ folder chứa extension đã obfuscate
 */

// Safe standalone target. It does not load the normal packaging toolchain.
if (process.argv[2] === '--geolab-only') {
    require('./geolab-build.cjs').buildManual(process.argv[3]).then(
        dir => console.log('GeoLab MV3: ' + dir),
        error => { console.error(error.message); process.exitCode = 1; }
    );
    return;
}

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let JavaScriptObfuscator = null;
try {
    JavaScriptObfuscator = require('javascript-obfuscator');
} catch (e) {
    console.log('ℹ️  Module "javascript-obfuscator" chưa cài đặt. Build sẽ copy file gốc.');
}

let acorn = null;
try {
    acorn = require('acorn');
} catch (e) {
    try {
        acorn = require(path.join(__dirname, 'node_modules', 'acorn'));
    } catch (e2) {}
}

let archiver = null;
try {
    archiver = require('archiver');
} catch (e) {
    console.log('ℹ️  Module "archiver" chưa cài đặt.');
}

const SRC_DIR = __dirname;
const PACKAGE_DIR = path.join(__dirname, '..', 'Package');
const DIST_DIR = path.join(PACKAGE_DIR, '_build_temp');

// Files to obfuscate
const OBFUSCATE_FILES = [
    'popup.js',
    'content.js',
    'web-auth-bridge.js',
    'interceptor.js',
    'background.js',
    'shared/text-mask.js',
    'core/config.js',
    'core/auth.js',
    'core/ui.js',
    'features/autopilot.js',
    'features/solveEngine.js',
    'features/geometryRenderer.js',
    'features/autovote.js',
    'features/dailyQuiz.js',
    'features/smartFilter.js'
];

// Files to copy as-is
const COPY_FILES = ['popup.html', 'popup.css', 'manifest.json'];
const COPY_DIRS = ['icon'];

// === AUTOMATIC INJECTED SCRIPT SCOPE PROTECTION ===
// Pre-processes code using AST to find all functions passed to chrome.scripting.executeScript
// and wraps them with disable/enable directives so their string literals and selectors
// are NOT rewritten into extension-scoped string array decoders (_0x...) which don't exist in web tabs.
function autoProtectInjectedScripts(code) {
    if (!acorn) return code;
    let ast;
    try {
        ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
    } catch (e) {
        return code;
    }

    const disableRanges = [];
    const namedFuncsToProtect = new Set();

    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression') {
            const callee = node.callee;
            const isExecuteScript = (
                (callee.type === 'MemberExpression' && callee.property?.name === 'executeScript') ||
                (callee.property?.value === 'executeScript')
            );
            if (isExecuteScript && node.arguments?.length > 0) {
                const arg = node.arguments[0];
                if (arg.type === 'ObjectExpression') {
                    for (const prop of arg.properties) {
                        if (prop.key?.name === 'func' || prop.key?.value === 'func') {
                            if (prop.value.type === 'Identifier') {
                                namedFuncsToProtect.add(prop.value.name);
                            } else if (prop.value.type === 'FunctionExpression' || prop.value.type === 'ArrowFunctionExpression') {
                                disableRanges.push({ start: prop.value.start, end: prop.value.end });
                            }
                        }
                    }
                }
            }
        }
        for (const key of Object.keys(node)) {
            const child = node[key];
            if (Array.isArray(child)) {
                for (const c of child) walk(c);
            } else if (child && typeof child === 'object') {
                walk(child);
            }
        }
    }
    walk(ast);

    if (namedFuncsToProtect.size > 0) {
        function walkDeclarations(node) {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'FunctionDeclaration' && node.id && namedFuncsToProtect.has(node.id.name)) {
                disableRanges.push({ start: node.start, end: node.end });
            } else if (node.type === 'VariableDeclaration') {
                for (const decl of node.declarations) {
                    if (decl.id?.type === 'Identifier' && namedFuncsToProtect.has(decl.id.name)) {
                        disableRanges.push({ start: node.start, end: node.end });
                    }
                }
            }
            for (const key of Object.keys(node)) {
                const child = node[key];
                if (Array.isArray(child)) {
                    for (const c of child) walkDeclarations(c);
                } else if (child && typeof child === 'object') {
                    walkDeclarations(child);
                }
            }
        }
        walkDeclarations(ast);
    }

    disableRanges.sort((a, b) => b.start - a.start);
    const filteredRanges = [];
    let lastStart = Infinity;
    for (const r of disableRanges) {
        if (r.end <= lastStart) {
            filteredRanges.push(r);
            lastStart = r.start;
        }
    }

    let modified = code;
    for (const r of filteredRanges) {
        const before = modified.slice(Math.max(0, r.start - 45), r.start);
        if (before.includes('javascript-obfuscator:disable')) continue;
        modified = modified.slice(0, r.start) +
            '/* javascript-obfuscator:disable */ ' +
            modified.slice(r.start, r.end) +
            ' /* javascript-obfuscator:enable */' +
            modified.slice(r.end);
    }
    return modified;
}

// Obfuscation config for standard extension context (Popup, UI, Core, Features)
const SAFE_OBFUSCATION_CONFIG = {
    compact: true,
    controlFlowFlattening: false, // Turned off: preserves async generator execution and avoids 10x size blowup
    deadCodeInjection: false,     // Turned off: prevents stack overflow and memory leaks
    debugProtection: false,
    disableConsoleOutput: false,
    identifierNamesGenerator: 'hexadecimal',
    log: false,
    numbersToExpressions: false,  // Turned off: prevents arithmetic evaluation overflow in timers
    renameGlobals: false,         // Keep false: Chrome Extension API compatibility
    selfDefending: false,
    simplify: true,
    splitStrings: false,          // Turned off: prevents corrupting UTF-8 Vietnamese chars and regexes
    stringArray: false,           // Turned off: prevents ESM hoisting delays, rotation loops, and injected tab ReferenceErrors
    target: 'browser-no-eval',    // Strict Chrome Extension MV3 CSP compatibility (no eval / no Function)
    ignoreImports: true,          // Cleanly preserves ES Module import/export graph structure
    transformObjectKeys: false,   // Turned off: keeps Chrome API option dictionaries intact
    unicodeEscapeSequence: false,
    sourceMap: false
};

// Obfuscation config for MAIN world script (interceptor.js) and Service Worker (background.js)
const MAIN_WORLD_CONFIG = {
    ...SAFE_OBFUSCATION_CONFIG
};

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function copyDir(src, dest) {
    ensureDir(dest);
    const entries = fs.readdirSync(src, { withFileTypes: true });
    for (const entry of entries) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            copyDir(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}

function createZip(sourceDir, outPath, folderName) {
    return new Promise((resolve, reject) => {
        ensureDir(path.dirname(outPath));
        if (fs.existsSync(outPath)) {
            try { fs.unlinkSync(outPath); } catch (e) {}
        }

        try {
            const archiverModule = require('archiver');
            let archive;
            if (archiverModule.ZipArchive) {
                archive = new archiverModule.ZipArchive({ zlib: { level: 9 } });
            } else if (typeof archiverModule === 'function') {
                archive = archiverModule('zip', { zlib: { level: 9 } });
            } else {
                throw new Error('Unsupported archiver module structure');
            }

            const output = fs.createWriteStream(outPath);

            output.on('close', () => {
                const stat = fs.statSync(outPath);
                const sizeMB = (stat.size / 1024 / 1024).toFixed(2);
                console.log(`📦 Đã đóng gói: ${path.relative(SRC_DIR, outPath)} (${sizeMB} MB, ${stat.size} bytes)`);
                resolve(true);
            });

            archive.on('error', (err) => reject(err));
            archive.pipe(output);
            archive.directory(sourceDir, folderName || false);
            archive.finalize();
        } catch (e) {
            try {
                const { execSync } = require('child_process');
                const srcPattern = path.join(sourceDir, '*');
                execSync(`powershell -Command "Compress-Archive -Path '${srcPattern}' -DestinationPath '${outPath}' -Force"`);
                const stat = fs.statSync(outPath);
                const sizeMB = (stat.size / 1024 / 1024).toFixed(2);
                console.log(`📦 Đã đóng gói (PowerShell fallback): ${path.relative(SRC_DIR, outPath)} (${sizeMB} MB, ${stat.size} bytes)`);
                resolve(true);
            } catch (fallbackErr) {
                reject(fallbackErr);
            }
        }
    });
}

async function runBuild() {
    console.log('🔧 Hoidap247 Automation — Build & Obfuscate Script v2.0');
    console.log('=====================================================\n');

    // Clean dist
    if (fs.existsSync(DIST_DIR)) {
        fs.rmSync(DIST_DIR, { recursive: true });
        console.log('🗑️  Cleaned old dist/');
    }
    ensureDir(DIST_DIR);

    // Generate integrity hashes
    const hashes = {};

    // Obfuscate JS files
    for (const file of OBFUSCATE_FILES) {
        const srcPath = path.join(SRC_DIR, file);
        const destPath = path.join(DIST_DIR, file);
        if (!fs.existsSync(srcPath)) {
            console.log(`⚠️  Skip: ${file} not found`);
            continue;
        }

        ensureDir(path.dirname(destPath));

        console.log(`🔒 Obfuscating: ${file}...`);
        const code = fs.readFileSync(srcPath, 'utf-8');
        const startTime = Date.now();

        // Generate hash of source
        hashes[file] = crypto.createHash('sha256').update(code).digest('hex').substring(0, 16);

        try {
            // Add build watermark
            const banner = `/* Hoidap247 Automation - Built ${new Date().toISOString().split('T')[0]} - DO NOT MODIFY */\n`;
            
            if (JavaScriptObfuscator) {
                const isMainOrWorker = file === 'interceptor.js' || file === 'background.js' || file === 'shared/text-mask.js';
                const fileConfig = isMainOrWorker ? MAIN_WORLD_CONFIG : SAFE_OBFUSCATION_CONFIG;
                const preparedCode = autoProtectInjectedScripts(code);
                const result = JavaScriptObfuscator.obfuscate(preparedCode, fileConfig);
                const obfuscated = banner + result.getObfuscatedCode();
                fs.writeFileSync(destPath, obfuscated);
                const origSize = (code.length / 1024).toFixed(1);
                const newSize = (obfuscated.length / 1024).toFixed(1);
                const ratio = (obfuscated.length / code.length * 100).toFixed(0);
                const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
                console.log(`   ✅ ${origSize}KB → ${newSize}KB (${ratio}%, ${elapsed}s) [hash: ${hashes[file]}]`);
            } else {
                fs.writeFileSync(destPath, banner + code);
                console.log(`   📄 Copied with banner: ${file}`);
            }
        } catch (e) {
            console.error(`   ❌ Error: ${e.message}`);
            // Copy original file as fallback
            fs.copyFileSync(srcPath, destPath);
            console.log(`   ⚠️  Copied original as fallback`);
        }
    }

    // Copy non-JS files
    for (const file of COPY_FILES) {
        const srcPath = path.join(SRC_DIR, file);
        if (fs.existsSync(srcPath)) {
            fs.copyFileSync(srcPath, path.join(DIST_DIR, file));
            console.log(`📄 Copied: ${file}`);
        }
    }

    // Copy directories
    for (const dir of COPY_DIRS) {
        const srcPath = path.join(SRC_DIR, dir);
        if (fs.existsSync(srcPath)) {
            copyDir(srcPath, path.join(DIST_DIR, dir));
            console.log(`📁 Copied: ${dir}/`);
        }
    }

    // Package the local editor only. GeoGebra runs on a separate web origin.
    await require('./geolab-build.cjs').stageEditor(DIST_DIR);

    // Write integrity manifest
    const manifest = {
        buildTime: new Date().toISOString(),
        files: hashes,
        obfuscationLevel: 'high',
        version: '2.0'
    };
    fs.writeFileSync(path.join(DIST_DIR, '.build-manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(`\n📋 Build manifest written: .build-manifest.json`);

    let version = '1.0.1';
    try {
        const m = JSON.parse(fs.readFileSync(path.join(SRC_DIR, 'manifest.json'), 'utf8'));
        if (m.version) version = m.version;
    } catch (e) {}
    const folderName = `Hoidap247Automation-V${version}`;
    console.log(`\n📦 Packaging extension zip → Package/ folder...`);

    // Dọn sạch toàn bộ file .zip cũ trong Package/ trước khi đóng gói file mới
    if (fs.existsSync(PACKAGE_DIR)) {
        const existingZips = fs.readdirSync(PACKAGE_DIR).filter(f => f.endsWith('.zip'));
        for (const z of existingZips) {
            try {
                fs.unlinkSync(path.join(PACKAGE_DIR, z));
                console.log(`🗑️  Đã xóa file zip cũ trong Package: ${z}`);
            } catch (delErr) {
                console.warn(`⚠️  Không thể xóa ${z}:`, delErr?.message);
            }
        }
    }

    const versionedZip = path.join(PACKAGE_DIR, `${folderName}.zip`);
    await createZip(DIST_DIR, versionedZip, false);

    // Clean up temp build directory
    fs.rmSync(DIST_DIR, { recursive: true });
    console.log('🗑️  Cleaned temp build directory');

    console.log('\n=====================================================');
    console.log('✅ Build & Packaging Complete!');
    console.log(`   Output: ${PACKAGE_DIR}`);
    console.log(`   Extension Zip: ${versionedZip}`);
    console.log(`   Structure: Files at root level (manifest.json at root)`);
    console.log(`   Total files: ${OBFUSCATE_FILES.length + COPY_FILES.length + COPY_DIRS.length}`);
    console.log('');
}

runBuild().catch(err => {
    console.error('❌ Build failed:', err);
    process.exit(1);
});
