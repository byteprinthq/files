<!doctype html>
<html lang="{{ app()->getLocale() }}" dir="{{ app()->getLocale() === 'ar' ? 'rtl' : 'ltr' }}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="color-scheme" content="light dark">
<title>{{ $what === 'file' ? $name : trans("ext-files::guest.$what") }}</title>
<style>{!! $style !!}</style>
</head>
<body>
<main>
@if ($what === 'file')
<h1><bdi dir="ltr">{{ $name }}</bdi></h1>
<dl>
<div><dt>{{ trans('ext-files::guest.size') }}</dt><dd><bdi dir="ltr">{{ $size }}</bdi></dd></div>
<div><dt>{{ trans('ext-files::guest.until') }}</dt><dd>{{ $until }}</dd></div>
<div><dt>{{ trans('ext-files::guest.left') }}</dt><dd>{{ $left }}</dd></div>
</dl>
<form method="post"><button type="submit">{{ trans('ext-files::guest.load') }}</button></form>
<p>{{ trans('ext-files::guest.care') }}</p>
@else
<h1>{{ trans("ext-files::guest.$what") }}</h1>
<p>{{ trans("ext-files::guest.{$what}_text") }}</p>
@endif
</main>
</body>
</html>
