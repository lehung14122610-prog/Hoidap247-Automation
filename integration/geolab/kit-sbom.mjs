import { digest, inventory, source, version } from './kit-integrity.mjs';

const external = (ref, name, purpose) => ({
    type: 'application', 'bom-ref': ref, name, scope: 'required',
    properties: [{ name: 'geolab:distribution', value: 'external, supplied by tester' },
        { name: 'geolab:purpose', value: purpose }],
});

// Files, operating prerequisites and the opt-in online service are separate.
// Package inventory excludes this generated BOM and the checksum list to avoid cycles.
export function billOfMaterials(files) {
    const application = 'geolab:manual:' + version;
    const project = {
        type: 'application', name: 'GeoLab Manual', version, 'bom-ref': application,
        properties: [
            { name: 'geolab:status', value: 'internal-test, no commercial distribution' },
            { name: 'geolab:license', value: 'NOASSERTION' },
            { name: 'geolab:payload-sha256', value: digest(Buffer.from(inventory(files))) },
            { name: 'geolab:scope', value: 'Unpacked payload excluding SBOM.cdx.json and CONTENTS.sha256' },
            { name: 'geolab:bundled-npm-packages', value: '0' },
        ],
    };
    const components = [
        external('external:node', 'Node.js', 'Local launcher and loopback server. Tested on Node 24.'),
        external('external:browser', 'Chromium-compatible browser', 'Web browser. MV3 is optional and unverified.'),
        ...[...files.keys()].sort().map(path => ({
            type: 'file', 'bom-ref': 'file:' + path, name: path,
            hashes: [{ alg: 'SHA-256', content: digest(files.get(path)) }],
        })),
    ];
    return {
        bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
        metadata: { component: project }, components,
        services: [{
            'bom-ref': 'service:geogebra-evaluation', name: 'GeoGebra Classic (optional educational evaluation)',
            endpoints: [source],
            externalReferences: [{ type: 'license', url: 'https://www.geogebra.org/license' }],
            properties: [{ name: 'geolab:distribution', value: 'external, not bundled, commercial approval pending' }],
        }],
        dependencies: [{ ref: application, dependsOn: [...components.map(o => o['bom-ref']), 'service:geogebra-evaluation'] }],
    };
}
