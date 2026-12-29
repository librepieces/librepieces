import { DEFAULT_BRAND_LOGOS } from '@activepieces/shared'

export const brandLogos = {
    normalize({ kind, url }: { kind: BrandLogoKind, url: string }): string {
        return UPSTREAM_DEFAULT_LOGO_URLS.includes(url) ? DEFAULT_BRAND_LOGOS[kind] : url
    },
    isDefault({ kind, url }: { kind: BrandLogoKind, url: string }): boolean {
        return brandLogos.normalize({ kind, url }) === DEFAULT_BRAND_LOGOS[kind]
    },
    columnTransformer(kind: BrandLogoKind): BrandLogoColumnTransformer {
        return {
            from: (value) => value === null ? null : brandLogos.normalize({ kind, url: value }),
            to: (value) => value,
        }
    },
}

const UPSTREAM_DEFAULT_LOGO_URLS: readonly string[] = [
    'https://cdn.activepieces.com/brand/full-logo.png',
    'https://cdn.activepieces.com/brand/full-logo.svg',
    'https://cdn.activepieces.com/brand/logo.svg',
    'https://cdn.activepieces.com/brand/logo.png',
    'https://cdn.activepieces.com/brand/favicon.ico',
    'https://activepieces.com/favicon.ico',
    'https://www.activepieces.com/favicon.ico',
]

type BrandLogoColumnTransformer = {
    from: (value: string | null) => string | null
    to: (value: string | null) => string | null
}

export type BrandLogoKind = keyof typeof DEFAULT_BRAND_LOGOS
