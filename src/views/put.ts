import { http } from '@pterodactyl/sdk';
import { Problem } from './load';

/** One file onto the server the way the panel's own upload goes: a signed address, then straight to the node. */
export async function putFile(uuid: string, folder: string, name: string, bytes: Uint8Array): Promise<void> {
    const { data } = await http.get<{ attributes: { url: string } }>(`/api/client/servers/${uuid}/files/upload`);
    const form = new FormData();
    form.append('files', new Blob([bytes as Uint8Array<ArrayBuffer>]), name);
    const answer = await fetch(`${data.attributes.url}&directory=${encodeURIComponent(`/${folder}`)}`, { method: 'POST', body: form, credentials: 'omit' }).catch(() => {
        throw new Problem('no_way');
    });
    if (answer.ok) return;
    const said = (await answer.json().catch(() => null)) as { error?: string } | null;
    throw said?.error ? { response: { data: { message: said.error } } } : new Problem('no_way');
}
