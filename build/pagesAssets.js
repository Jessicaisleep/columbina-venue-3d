// Project Pages uses /<repository>/, while local development uses /.
// Include JSON so the NPC texture lookup keys match the PMX loader's URLs.
const assetRoot = /(["'`])\/(?=(?:art|audio|basis|columbina|fonts|forest|mmd|models|moon-sisters|motion|npc-textures|rail|sky|textures|venue)\/|atlas-autumn\.png\b)/g;

export function pagesAssets() {
    let base = '/';
    return {
        name: 'venue-public-paths',
        enforce: 'pre',
        apply: 'build',
        configResolved(config) {
            base = config.base;
            if (!/^\/(?:[a-zA-Z0-9_.-]+\/)*$/.test(base)) throw new Error('Expected a pathname for Vite base');
        },
        transform(code, id) {
            if (base === '/' || id.includes('/node_modules/') ||
                !/\/src\/.*\.(?:[tj]sx?|json)$/.test(id)) return null;
            const updated = code.replace(assetRoot, (_, quote) => quote + base);
            return updated === code ? null : { code: updated, map: null };
        },
    };
}
