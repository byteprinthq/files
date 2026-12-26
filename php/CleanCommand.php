<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Console\Command;

final class CleanCommand extends Command
{
    protected $signature = 'files:clean';

    protected $description = 'Remove at once what the panel removes by itself every hour: old versions, versions of files an egg hides, ended links and uploads nobody came back for.';

    public function handle(): int
    {
        Tidy::anew();
        $gone = Tidy::run(600) + Tidy::uploads(microtime(true) + 600);
        $this->components->info("$gone removed.");

        return self::SUCCESS;
    }
}
