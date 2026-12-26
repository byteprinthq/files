import { http, httpErrorToHuman, queryClient, type CorePanelDestination, type PanelDestination } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';

export type Tab = 'search' | 'space' | 'pull' | 'versions';
export interface About {
    parts: Record<Tab | 'helps' | 'preview' | 'check' | 'desk' | 'open' | 'tail' | 'large' | 'share', boolean>;
    /** The largest text the panel's editor opens, in bytes. */
    edit: number;
    /** `whole`: the program on the node answers, so text can be searched, too. */
    search: { whole: boolean; message: string | null; folders: number };
    favourites: string[];
    templates: { name: string; text: string }[];
}
export interface Version {
    id: number;
    path: string;
    size: number;
    by: string | null;
    at: string;
}

export const address = (uuid: string) => `/api/client/servers/${uuid}/extensions/files`;

export const useAbout = (uuid: string) =>
    useQuery({
        queryKey: ['files', uuid, 'about'],
        queryFn: async () => (await http.get<About>(address(uuid))).data,
        staleTime: 60_000,
    });

export const setFavourites = (uuid: string, favourites: string[]) =>
    queryClient.setQueryData<About>(['files', uuid, 'about'], (about) => about && { ...about, favourites });

/** Laravel puts a plain refusal in `message`, the panel in `errors`; both are for people. */
export function why(error: unknown): string {
    const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message;
    return typeof message === 'string' && message ? message : httpErrorToHuman(error);
}

const encode = (path: string) => `/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;

/** The panel's editor. `line` is read by our layer over it. */
export const toFile = (id: string, path: string, line?: number): CorePanelDestination => ({
    to: '/server/$id/files/$action',
    params: { id, action: 'edit' },
    hash: encode(path),
    search: line ? { line } : undefined,
});
export const toFolder = (id: string, path: string): CorePanelDestination => ({ to: '/server/$id/files', params: { id }, hash: encode(path) });
export const toTool = (id: string, tab: Tab, search: Record<string, string> = {}): PanelDestination => ({ extension: 'files', screen: 'main', params: { id }, search: { tab, ...search } });
