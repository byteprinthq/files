import { useExtensionTranslation } from './spoken';

/** The words of resources/lang/<language>/ui.php, from the build. Text for people never stands in the code. Until they are here `ready` is false and every word is empty. */
export function useWords() {
    const { t, locale, ready } = useExtensionTranslation('ui');
    return { locale, t, ready };
}
