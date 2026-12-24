<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Console\Command;
use Pterodactyl\Models\Server;

final class CleanCommand extends Command
{
    protected $signature = 'files:clean';

    protected $description = 'Remove earlier versions that are older than the owner wants to keep them, or of files an egg hides.';

    public function handle(): int
    {
        $days = Rules::number('versions_days');
        $gone = $days > 0 ? Version::query()->where('created_at', '<', now()->subDays($days))->delete() : 0;
        $gone += Version::query()->where('until', '<', now())->delete();
        // Versions from the time before an egg began to hide a file.
        foreach (Server::query()->whereIn('id', Version::query()->select('server_id'))->with('egg')->lazyById(100) as $server) {
            if (! Hidden::byEgg($server)) {
                continue;
            }
            $hidden = Hidden::of($server);
            foreach (Version::in($server)->toBase()->groupBy('place')->selectRaw('place, min(path) as path')->get() as $one) {
                $gone += $hidden->has((string) $one->path) ? Version::in($server)->where('place', $one->place)->delete() : 0;
            }
        }
        $this->components->info("$gone removed.");

        return self::SUCCESS;
    }
}
