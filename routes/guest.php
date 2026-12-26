<?php

use Files\GuestController;
use Illuminate\Support\Facades\Route;

// /extensions/files/<address>. Open to everybody who knows the address. Nobody is signed in here and no cookies are set.
// Looking at the page changes nothing: programs that show a preview of links look at it, too. Only the press on the button counts.
Route::withoutMiddleware('web')->where(['key' => '[^/]{1,300}'])->group(function (): void {
    Route::get('/{key}', [GuestController::class, 'show'])->middleware('throttle:60,1,filesx-guest');
    Route::post('/{key}', [GuestController::class, 'load'])->middleware('throttle:20,1,filesx-load');
});
