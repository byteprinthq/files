/**
 * The panel asks "leave and lose your changes?" whenever its editor holds a text that is not saved. Between the files of the desk nothing is
 * lost, because the text stays with its tab. So before we go to another file ourselves, the editor puts its text there and lets go of it.
 * Every other way out (the menu, the back button, closing the window) still asks.
 */
let letGo: (() => Promise<boolean>) | null = null;
/** `act` answers whether the page may be left. */
export const onLeave = (act: () => Promise<boolean>) => {
    letGo = act;
    return () => {
        if (letGo === act) letGo = null;
    };
};
export const leave = async (): Promise<boolean> => (await letGo?.()) ?? true;
