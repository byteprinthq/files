<?php

// What calculates and parses, without a server. Runs in the panel: php units.php
declare(strict_types=1);

use Files\Address;
use Files\Hidden;
use Files\Outside;
use Files\Path;
use Files\SlowSearch;
use Files\Templates;
use Files\Unpacked;
use Illuminate\Contracts\Console\Kernel;

require '/app/vendor/autoload.php';
(require '/app/bootstrap/app.php')->make(Kernel::class)->bootstrap();
$wrong = $asked = 0;
$is = function (string $what, mixed $want, mixed $got) use (&$wrong, &$asked): void {
    $asked++;
    if ($want !== $got) {
        $wrong++;
        echo "WRONG $what: wanted ", json_encode($want), ', got ', json_encode($got), "\n";
    }
};

foreach ([['', ''], ['/', ''], ['../../etc/passwd', 'etc/passwd'], ['a/./b//c/', 'a/b/c'], ['a/../../b', 'b'], ['a/b/../c', 'a/c']] as [$in, $out]) {
    $is("clean $in", $out, Path::clean($in));
}
foreach (['', '.', '..', 'a/b', "a\nb", str_repeat('x', 256)] as $name) {
    $is('name '.substr($name, 0, 9), false, Path::isName($name));
}
$is('name fine', true, Path::isName('ملف 1.yml'));
foreach ([['*.yml', 'a/b.YML', true], ['*.yml', 'a/b.yml.bak', false], ['{*.yml,*.json}', 'x/y.json', true], ['logs/*', 'logs/a', true], ['logs/*', 'logs/a/b', false], ['logs/**', 'logs/a/b', true], ['?.txt', 'ab.txt', false]] as [$pattern, $path, $fits]) {
    $is("fits $pattern $path", $fits, Path::fits($path, $pattern));
}

$hidden = new Hidden(['# remark', '', '*.key', 'secret/', '/top.txt', 'a/**/z', '!public.key', 'x[0-9].bin', 7]);
foreach ([['my.key', true], ['deep/my.key', true], ['public.key', false], ['secret/in.txt', true], ['b/secret/in.txt', true], ['secret', false], ['top.txt', true], ['b/top.txt', false], ['a/z', true], ['a/b/c/z', true], ['x1.bin', true], ['xa.bin', false], ['', false]] as [$path, $has]) {
    $is("hidden $path", $has, $hidden->has($path));
}
$is('hidden folder', true, $hidden->has('secret', true));

$read = Templates::read("a remark\n=== one.txt\r\nfirst\n\n=== ../two\nno\n=== three.md\n");
$is('templates', [['name' => 'one.txt', 'text' => "first\n"], ['name' => 'three.md', 'text' => '']], $read);
$is('first templates', 5, count(Templates::read(Templates::FIRST)));

$is('gz', ['text' => "a\nb\n", 'size' => 4, 'first' => 1, 'early' => false], Unpacked::end(gzencode("a\nb\n")));
$is('gz of two', "a\nb\n", Unpacked::end(gzencode("a\n").gzencode("b\n"))['text']);
$is('gz broken', null, Unpacked::end('no gzip at all'));
$is('gz binary', null, Unpacked::end(gzencode("a\0b")));
$long = implode('', array_map(fn (int $n): string => "line $n\n", range(1, 200_000)));
$end = Unpacked::end(gzencode($long));
$is('gz long, last', true, str_ends_with($end['text'], "line 200000\n"));
$is('gz long, number of the first', "line {$end['first']}", strtok($end['text'], "\n"));
$cut = Unpacked::end(substr(gzencode($long), 0, 200_000));
$is('gz cut off', true, $cut['size'] > 0 && $cut['size'] < strlen($long));
$is('gz cut off says so', true, $cut['early']);
// Very many small members: twice as many may not take four times as long.
$many = str_repeat(gzencode("a line\n"), 70_000);
$start = microtime(true);
$end = Unpacked::end($many);
$took = microtime(true) - $start;
printf("%d members in %.2f s\n", 70_000, $took);
$is('gz of many, all of it', [490_000, false], [$end['size'], $end['early']]);
$is('gz of many is quick', true, $took < 3);
$start = microtime(true);
$end = Unpacked::end(str_repeat(gzencode(''), 1_500_000));
$is('gz has an end', true, microtime(true) - $start < 6);
foreach (['a\~b' => 'a~b', '\~' => 'x~', '~' => '~', 'a/b' => 'a/b'] as $pattern => $name) {
    $is("pattern $pattern", 1, preg_match(SlowSearch::matcher(['pattern' => true, 'text' => (string) $pattern, 'whole_words' => false, 'same_case' => true]), $name));
}
$is('moved', [['a', 'b'], ['b', 'c']], Files\MovesVersions::moved([['a', 'b'], ['b', 'c'], ['d', 'e'], ['f', 'g'], ['h', 'i']], ['a' => true, 'b' => true, 'c' => false, 'd' => true, 'e' => true, 'f' => false, 'g' => true, 'h' => true, 'i' => false], ['a' => false, 'b' => true, 'c' => true, 'd' => true, 'e' => true, 'f' => false, 'g' => true, 'h' => true, 'i' => false]));

// Passwords and keys in lines of settings.
$secrets = new Files\Secrets((new Pterodactyl\Models\Server)->forceFill(['uuid' => 'a-server']));
$seal = Files\Secrets::SIGN.'[0-9a-f]{12}'.Files\Secrets::SIGN;
$plain = fn (string $text): string => (string) preg_replace("/$seal/u", '#', $secrets->text($text));
foreach ([
    'rcon.password=hunter2' => 'rcon.password=#', 'rcon.password = with space # and more' => 'rcon.password = #', 'enable-rcon=true' => 'enable-rcon=true', 'rcon.port=25575' => 'rcon.port=25575', 'rcon.password=' => 'rcon.password=',
    '  password: "a \\" b" # why' => '  password: "#" # why', "secret-key: 'it''s'" => "secret-key: '#'", 'token: ~' => 'token: ~', '# password: old' => '# password: #', '{"dbPassword": "abc", "user": "x"}' => '{"dbPassword": "#", "user": "x"}',
    '{"token":12345,"name":"n"}' => '{"token":#,"name":"n"}', '"key": "abc"' => '"key": "#"', 'DB_PASSWORD=abc' => 'DB_PASSWORD=#', 'export API_KEY="abc"' => 'export API_KEY="#"', 'apiKey = "abc"' => 'apiKey = "#"', 'max-tokens: 5' => 'max-tokens: 5', 'require-password: true' => 'require-password: true',
    'monkey: brown' => 'monkey: brown', 'keyboard: de' => 'keyboard: de', 'compass: north' => 'compass: north', 'url: https://user:pw@host/x' => 'url: https://#@host/x', 'hook: https://discord.com/api/webhooks/123/ab-c' => 'hook: https://discord.com/api/webhooks/#',
    'rcon.password hunter2' => 'rcon.password #', 'rcon_password "a b"' => 'rcon_password "#"', 'the password is wrong' => 'the password is wrong', '+rcon.password hunter2 +server.port 1' => '+rcon.password # +server.port 1', '<password>abc</password>' => '<password>#</password>', 'admin.password=1234' => 'admin.password=#',
    "password: |\n  one\n  two\nname: x" => "password: |\n  #\n  #\nname: x", "tokens:\n  - a\n  - b\nname: x" => "tokens:\n  #\n  #\nname: x", "tokens:\n- a\nname: x" => "tokens:\n#\nname: x", "password=a\\\nb\nc=d" => "password=#\n#\nc=d", "\"secrets\": [\n  \"a\"\n],\n\"b\": 1" => "\"secrets\": [\n  #\n],\n\"b\": 1",
    "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\nx" => "-----BEGIN PRIVATE KEY-----\n#\n#\nx", "a\r\npassword=b\r\n" => "a\r\npassword=#\r\n", 'пароль: тайна' => 'пароль: #',
] as $in => $out) {
    $is("secret $in", $out, $plain((string) $in));
}
$is('same value, same seal', $secrets->text('password=a'), str_replace('token', 'password', $secrets->text('token=a')));
$is('other value, other seal', false, $secrets->text('password=a') === $secrets->text('password=b'));
$is('line', ['text' => 'token=b', 'values' => ['b']], $secrets->line("a\ntoken=b\n", 2));
$is('no such line', null, $secrets->line('a', 5));
$hit = $secrets->hit(['path' => 'x', 'line' => 1, 'text' => 'é rcon.password=hunter2', 'from' => 2, 'to' => 6]);
$is('hit before the value', 'rcon', mb_substr($hit['text'], $hit['from'], $hit['to'] - $hit['from']));
$hit = $secrets->hit(['path' => 'x', 'line' => 1, 'text' => 'password: "hunter2" # rcon', 'from' => 22, 'to' => 26]);
$is('hit behind the value', 'rcon', mb_substr($hit['text'], $hit['from'], $hit['to'] - $hit['from']));
$hit = $secrets->hit(['path' => 'x', 'line' => 1, 'text' => 'password=hunter2', 'from' => 11, 'to' => 14]);
$is('hit in the value is all of it', 1, preg_match("/^$seal\$/u", mb_substr($hit['text'], $hit['from'], $hit['to'] - $hit['from'])));
$hit = $secrets->hit(['path' => 'x', 'line' => 1, 'text' => str_repeat('a1', 40), 'from' => 60, 'to' => 64]);
$is('hit in a cut value', false, str_contains($hit['text'], 'a1a1'));
$start = microtime(true);
$secrets->text(str_repeat("some.setting: value\npassword: abc\n", 60_000));
$took = microtime(true) - $start;
printf("120000 lines in %.2f s\n", $took);
$is('secrets are quick', true, $took < 4);
$start = microtime(true);
$secrets->text(str_repeat('x', 2_000_000).'password=abc');
$is('one very long line', true, microtime(true) - $start < 2);
$is('bytes that are no text', true, ! str_contains($secrets->text("caf\xe9 password=abc"), 'abc'));

$bomb = str_repeat(gzencode(str_repeat(' ', 30 * 1024 * 1024), 9), 10);
$start = microtime(true);
$bomb = Unpacked::end($bomb);
$is('gz bomb stops', true, $bomb['early'] && strlen($bomb['text']) <= 1024 * 1024);
echo 'bomb: ', round(microtime(true) - $start, 1), " s\n";

$fits = fn (string $text, string $name, array $more = []): bool => preg_match(SlowSearch::matcher(['text' => $text, 'pattern' => false, 'whole_words' => false, 'same_case' => false, ...$more]), $name) === 1;
$is('search part', true, $fits('PAPER', 'paper-1.21.jar'));
$is('search case', false, $fits('PAPER', 'paper-1.21.jar', ['same_case' => true]));
$is('search word', false, $fits('pap', 'paper.jar', ['whole_words' => true]));
$is('search dot is a dot', false, $fits('r.j', 'paperxjar'));
$is('search pattern', true, $fits('^p.*~?jar$', 'paper.jar', ['pattern' => true]));
try {
    $fits('(', 'x', ['pattern' => true]);
    $is('search bad pattern', 'refused', 'let through');
} catch (Symfony\Component\HttpKernel\Exception\HttpException $problem) {
    $is('search bad pattern', 422, $problem->getStatusCode());
}

foreach (['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.16.5.5', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '224.0.0.1', 'ff02::1', '255.255.255.255'] as $address) {
    $is("private $address", false, Outside::isPublic($address));
}
foreach (['1.1.1.1', '2606:4700:4700::1111'] as $address) {
    $is("public $address", true, Outside::isPublic($address));
}
foreach (['http://example.com/a', 'ftp://example.com', 'https://a:b@example.com/', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://localhost/a', 'https://169.254.169.254/latest', 'https://2130706433/', 'https://0x7f.1/', 'file:///etc/passwd', 'nothing', 'https://'] as $address) {
    try {
        Address::look($address);
        $is("refuses $address", 'refused', 'let through');
    } catch (Files\Refused) {
        $asked++;
    }
}
echo $wrong ? "$wrong of $asked wrong\n" : "$asked fine\n";
exit($wrong ? 1 : 0);
