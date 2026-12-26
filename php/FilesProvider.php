<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Translation\FileLoader;
use Pterodactyl\Contracts\Files\RenamesFiles;
use Pterodactyl\Contracts\Files\WritesFileContents;
use Pterodactyl\Extensions\ExtensionProvider;
use Pterodactyl\Services\Extensions\ExtensionSettingsDefinition;

final class FilesProvider extends ExtensionProvider
{
    public function boot(): void
    {
        $this->loadExtensionTranslations();
        // The sentences for the activity log of the panel, which only reads its own files.
        $loader = $this->app->make('translator')->getLoader();
        if ($loader instanceof FileLoader) {
            $loader->addPath($this->extensionPath('resources', 'activity'));
        }
        $this->registerSettings(new ExtensionSettingsDefinition($this->settings(), Rules::form()));
        $say = fn (string $key): string => (string) trans("ext-files::settings.$key");
        $this->registerPermissions($say('rights'), array_combine(Rules::RIGHTS, array_map(fn (string $right): string => $say("right_$right"), Rules::RIGHTS)));
        // Only for our own addresses: routes nobody asks for make every page of the panel slower.
        if (OwnRoutes::needed($this->id())) {
            $this->loadExtensionViews();
            $this->registerApiRoutes();
            $this->registerWebRoutes($this->extensionPath('routes', 'guest.php'));
        }
        $this->registerCommands([CleanCommand::class]);
        $this->registerSchedule(fn (Schedule $schedule) => $schedule->call(Tidy::piece(...))->hourlyAt(crc32($this->id()) % 59 + 1)->when(Tidy::waits(...))->name('files:tidy')->withoutOverlapping(5));

        $this->wrapAction(WritesFileContents::class, fn (WritesFileContents $inner): WritesFileContents => new KeepsVersions($inner));
        $this->wrapAction(RenamesFiles::class, fn (RenamesFiles $inner): RenamesFiles => new MovesVersions($inner));
    }
}
