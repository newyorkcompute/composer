#pragma once

/// Gives a function a name that JavaScript can call it by.
#if defined(__wasm__)
#define COMPOSER_EXPORT(name) __attribute__((export_name(name)))
#else
#define COMPOSER_EXPORT(name)
#endif
