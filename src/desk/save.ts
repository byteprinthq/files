import { http } from '@pterodactyl/sdk';

const files = (uuid: string) => `/api/client/servers/${uuid}/files`;

/** A text file through the panel's own reading, so its limits and rights hold. */
export const readText = async (uuid: string, path: string): Promise<string> =>
    (await http.get<string>(`${files(uuid)}/contents`, { params: { file: `/${path}` }, responseType: 'text', transformResponse: (text: string) => text, timeout: 60_000 })).data;

/** Through the panel's own saving, so rights, activity and earlier versions work as everywhere. */
export const write = async (uuid: string, path: string, contents: string | Blob): Promise<void> => {
    await http.post(`${files(uuid)}/write`, contents, { params: { file: `/${path}` }, headers: { 'Content-Type': 'text/plain' }, transformRequest: (data: string | Blob) => data, timeout: 120_000 });
};

/** Fields and editors of a browser know one kind of line end only. A file that had the other one throughout gets it back. */
export const withEnds = (text: string, like: string) => (/\r\n/.test(like) && !/(^|[^\r])\n/.test(like) ? text.replace(/\r?\n/g, '\r\n') : text);
export const plain = (text: string) => text.replace(/\r\n?/g, '\n');
