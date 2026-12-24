export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
/** Without slashes at the ends, as the panel's PHP and the node write it. */
export const clean = (path: string) => {
    const parts: string[] = [];
    for (const part of path.split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
};

const text = /\.(txt|md|log|ya?ml|json5?|jsonc|toml|properties|conf|cfg|cnf|ini|env|xml|html?|css|js|mjs|cjs|ts|lua|py|rb|php|sh|bash|bat|ps1|sk|cs|java|kt|sql|csv|tsv|mcmeta|mcfunction|lang|snbt|vdf|acf|lst|list|service|gradle|pteroignore|gitignore)$/i;
/** Whether the panel's editor is the place for it. Names without an ending are mostly text. */
export const isText = (path: string) => text.test(path) || !nameOf(path).includes('.');

const pictures: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
export const pictureKind = (path: string): string | null => pictures[nameOf(path).toLowerCase().split('.').at(-1) ?? ''] ?? null;
/** A packed text, not a packed folder. */
export const isPackedText = (path: string) => /\.gz$/i.test(path) && !/\.(tar|tgz|cpio|img|iso|sql)\.gz$/i.test(path);
