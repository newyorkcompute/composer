#pragma once

/// Says where to make something. The standard library has this, but WebAssembly has no library.
struct InPlace {};

/// Makes a voice where it will stay. A copy of one is larger than the stack of WebAssembly.
inline void* operator new(decltype(sizeof(0)), InPlace, void* place) noexcept { return place; }
