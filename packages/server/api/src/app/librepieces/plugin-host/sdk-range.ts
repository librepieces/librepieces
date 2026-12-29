export const sdkRange = {
    satisfies({ version, range }: { version: string, range: string }): boolean {
        const current = parse(version)
        const caret = range.startsWith('^')
        const wanted = parse(caret ? range.slice(1) : range)
        if (current === null || wanted === null) {
            return false
        }
        if (!caret) {
            return compare(current, wanted) === 0
        }
        if (compare(current, wanted) < 0) {
            return false
        }
        if (wanted.major > 0) {
            return current.major === wanted.major
        }
        if (wanted.minor > 0) {
            return current.major === 0 && current.minor === wanted.minor
        }
        return current.major === 0 && current.minor === 0 && current.patch === wanted.patch
    },
}

function parse(text: string): Version | null {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text.trim())
    if (match === null) {
        return null
    }
    return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }
}

function compare(a: Version, b: Version): number {
    return a.major - b.major || a.minor - b.minor || a.patch - b.patch
}

type Version = { major: number, minor: number, patch: number }
