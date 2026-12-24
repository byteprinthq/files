<?php

declare(strict_types=1);

namespace Files;

use Node\Program;
use Node\Trouble;
use Pterodactyl\Facades\Extensions;
use Pterodactyl\Models\Server;

/** The program beside Wings, when the extension Node is here and the node of this server has it. */
final class Helper
{
    /** @return array{Program|null, string|null} the program, or why there is none, in a sentence for people */
    public static function of(Server $server, string $what): array
    {
        if (! class_exists(Program::class) || ! Extensions::isAvailable('node')) {
            return [null, Rules::say('no_node')];
        }
        $program = Program::of($server);
        $reason = $program->whyNot($what);

        return $reason === null ? [$program, null] : [null, (new Trouble($reason))->getMessage()];
    }
}
