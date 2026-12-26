import { http } from '@pterodactyl/sdk';
import { address } from './api';
import { checkJson, checkProperties, type kindOf, type Mistake } from './check';

/** The first mistake in a settings file. YAML is looked at by the panel; without an answer nothing is wrong. */
export async function findMistake(uuid: string, kind: ReturnType<typeof kindOf>, text: string): Promise<Mistake | null> {
    if (kind === 'json') return checkJson(text);
    if (kind === 'properties') return checkProperties(text);
    if (kind !== 'yaml' || !text.trim() || text.length > 512 * 1024) return null;
    try {
        const { data } = await http.post<{ line: number | null; kind?: string; name?: string }>(`${address(uuid)}/check`, text, { headers: { 'Content-Type': 'text/plain' }, transformRequest: (data: string) => data, timeout: 8000 });
        return data.line ? { line: data.line, key: `yaml_${data.kind ?? 'other'}`, values: { name: data.name ?? '' } } : null;
    } catch {
        // No answer is no reason to keep somebody from saving.
        return null;
    }
}
