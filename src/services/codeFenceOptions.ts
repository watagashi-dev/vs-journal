export const CODE_FENCE_OPTION_DEFINITIONS = [
    { name: 'diff', description: 'Render the code block as a diff.' },
    { name: 'wrap', description: 'Wrap long lines in the code block.' },
    { name: 'linenumber', description: 'Show line numbers in the code block.' },
    { name: 'notab', description: 'Hide the code language tab.' }
] as const;

const codeFenceOptionNames = new Set<string>(
    CODE_FENCE_OPTION_DEFINITIONS.map(option => option.name)
);

export function normalizeCodeFenceOptionTokens(info: string): string[] {
    return info
        .trim()
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map(token => token.toLowerCase());
}

export type CodeFenceCompletionContext =
    | { kind: 'language'; prefix: string; suffixLength: number }
    | { kind: 'option'; prefix: string; usedOptions: Set<string> };

export function getCodeFenceCompletionContext(
    lines: readonly string[],
    lineIndex: number,
    character: number
): CodeFenceCompletionContext | undefined {
    let openFence: { marker: string; length: number } | undefined;

    for (let index = 0; index <= lineIndex; index++) {
        const line = lines[index] ?? '';
        const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);

        if (openFence) {
            if (fenceMatch) {
                const marker = fenceMatch[1][0];
                const suffix = fenceMatch[2];
                if (
                    marker === openFence.marker
                    && fenceMatch[1].length >= openFence.length
                    && /^\s*$/.test(suffix)
                ) {
                    openFence = undefined;
                    continue;
                }
            }

            if (index === lineIndex) {
                return undefined;
            }

            continue;
        }

        if (!fenceMatch) {
            continue;
        }

        if (index !== lineIndex) {
            openFence = {
                marker: fenceMatch[1][0],
                length: fenceMatch[1].length
            };
            continue;
        }

        const infoStart = line.indexOf(fenceMatch[1]) + fenceMatch[1].length;
        const infoBeforeCursor = line.slice(infoStart, character);
        const languageMatch = infoBeforeCursor.match(/^\s*(\S+)(?:\s+([\s\S]*))?$/);

        if (!languageMatch) {
            return undefined;
        }

        const language = languageMatch[1];
        const optionText = languageMatch[2];
        if (optionText === undefined) {
            const suffixLength = line.slice(character).match(/^\S*/)?.[0].length ?? 0;
            return { kind: 'language', prefix: language, suffixLength };
        }

        if (language.toLowerCase() === 'math') {
            return undefined;
        }

        const currentTokenMatch = optionText.match(/\S*$/);
        const prefix = currentTokenMatch?.[0] ?? '';
        const completedText = prefix
            ? optionText.slice(0, -prefix.length)
            : optionText;
        const usedOptions = new Set(
            normalizeCodeFenceOptionTokens(completedText)
                .filter(token => codeFenceOptionNames.has(token))
        );

        return { kind: 'option', prefix, usedOptions };
    }

    return undefined;
}
