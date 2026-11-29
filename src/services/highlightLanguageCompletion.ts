import { HIGHLIGHT_LANGUAGE_COMPLETIONS } from './highlightLanguageCompletions';

export function getHighlightLanguageCompletionItems(prefix: string) {
    if (!prefix) {
        return [];
    }

    const normalizedPrefix = prefix.toLowerCase();
    return HIGHLIGHT_LANGUAGE_COMPLETIONS.filter(language =>
        language.id.toLowerCase().startsWith(normalizedPrefix)
    );
}
