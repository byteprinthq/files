<?php

// With Plans: parts, the largest fetched file, days of versions.
// docker cp . <panel>:/tmp/wire-files && docker exec <panel> php /tmp/wire-files/tests/plans.php
declare(strict_types=1);

use Files\Address;
use Files\CleanCommand;
use Files\PullController;
use Files\Rules;
use Files\Version;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\NullOutput;

require __DIR__.'/stand.php';
$tables();
$begin();
$parts = ['search', 'space', 'pull', 'versions', 'helps'];
$covers = fn (): array => array_values(array_filter($parts, fn (string $part): bool => Rules::covers($part, $server)));
$before = $covers();
$mb = Rules::number('pull_megabytes');
$days = Rules::number('versions_days');

$is('without: the parts of the panel', $parts, $before);
$is('without: size of the panel', $mb, Rules::pullMegabytes($server));
$is('without: days of the panel', $days, Rules::versionDays($server));

$plans();
$is('defaults change nothing', $before, $covers());
$limit([], false);
$is('closed: nothing', [], $covers());
$limit(['parts' => ['search']]);
$is('only search', ['search'], $covers());
$is('only search: the page is told', false, Rules::parts($owner, $server)['pull']);

$limit(['pull_size' => 5]);
$is('smaller of the two', 5, Rules::pullMegabytes($server));
$limit(['pull_size' => 1_000_000]);
$is('the panel stays the bound', $mb, Rules::pullMegabytes($server));
$limit(['pull_size' => 5]);
$fits = new ReflectionMethod(PullController::class, 'fits');
$address = (new ReflectionClass(Address::class))->newInstanceWithoutConstructor();
(new ReflectionProperty(Address::class, 'size'))->setValue($address, 6 * 1024 * 1024);
$is('too large, with the number', true, str_contains($no(fn () => $fits->invoke(new PullController, $server, $address)), '5'));

$limit(['version_days' => 3]);
Version::keep($server, $owner, 'plans-test.txt', 'one');
$kept = Version::in($server)->orderByDesc('id')->first();
$is('a version gets the end of the plan', 3, (int) round(now()->diffInDays($kept->until)));
$limit(['version_days' => 1]);
$is('shortened: what is kept keeps its time', 3, (int) round(now()->diffInDays($kept->fresh()->until)));
$limit([]);
Version::keep($server, $owner, 'plans-test.txt', 'two');
$is('no limit: no end of its own', null, Version::in($server)->orderByDesc('id')->first()->until);
Version::query()->whereKey($kept->id)->update(['until' => now()->subMinute()]);
$clean = new CleanCommand;
$clean->setLaravel($app);
$clean->run(new ArrayInput([]), new NullOutput);
$is('the cleaner removes what is past its end', null, Version::query()->find($kept->id));
$is('and nothing else', 1, Version::in($server)->where('path', 'plans-test.txt')->count());
$end();
