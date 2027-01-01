;; Adds up rows of 32-bit floats, each times its own weight, 16 frames at a time.
;; This is where nearly all of the time goes when the pitch network runs, and
;; plain JavaScript adds one frame at a time.
(module
  (import "env" "memory" (memory 1))
  (func (export "weightedSum")
    (param $output i32)   ;; where to write, in bytes
    (param $frames i32)   ;; rounded up to a multiple of 16
    (param $terms i32)    ;; pairs of a row's place in bytes (i32) and its weight (f32)
    (param $termsEnd i32)
    (param $bias f32)     ;; added to every frame
    (param $floor f32)    ;; lower results become this
    (local $done i32) (local $bytes i32) (local $term i32) (local $place i32)
    (local $weight v128) (local $biases v128) (local $floors v128)
    (local $sum0 v128) (local $sum1 v128) (local $sum2 v128) (local $sum3 v128)
    (local.set $biases (f32x4.splat (local.get $bias)))
    (local.set $floors (f32x4.splat (local.get $floor)))
    (local.set $bytes (i32.shl (local.get $frames) (i32.const 2)))
    (loop $block
      (local.set $sum0 (local.get $biases))
      (local.set $sum1 (local.get $biases))
      (local.set $sum2 (local.get $biases))
      (local.set $sum3 (local.get $biases))
      (local.set $term (local.get $terms))
      (loop $next
        (local.set $place (i32.add (i32.load (local.get $term)) (local.get $done)))
        (local.set $weight (v128.load32_splat offset=4 (local.get $term)))
        (local.set $sum0 (f32x4.add (local.get $sum0)
          (f32x4.mul (local.get $weight) (v128.load align=4 (local.get $place)))))
        (local.set $sum1 (f32x4.add (local.get $sum1)
          (f32x4.mul (local.get $weight) (v128.load offset=16 align=4 (local.get $place)))))
        (local.set $sum2 (f32x4.add (local.get $sum2)
          (f32x4.mul (local.get $weight) (v128.load offset=32 align=4 (local.get $place)))))
        (local.set $sum3 (f32x4.add (local.get $sum3)
          (f32x4.mul (local.get $weight) (v128.load offset=48 align=4 (local.get $place)))))
        (local.set $term (i32.add (local.get $term) (i32.const 8)))
        (br_if $next (i32.lt_u (local.get $term) (local.get $termsEnd))))
      (local.set $place (i32.add (local.get $output) (local.get $done)))
      (v128.store align=4 (local.get $place)
        (f32x4.max (local.get $sum0) (local.get $floors)))
      (v128.store offset=16 align=4 (local.get $place)
        (f32x4.max (local.get $sum1) (local.get $floors)))
      (v128.store offset=32 align=4 (local.get $place)
        (f32x4.max (local.get $sum2) (local.get $floors)))
      (v128.store offset=48 align=4 (local.get $place)
        (f32x4.max (local.get $sum3) (local.get $floors)))
      (local.set $done (i32.add (local.get $done) (i32.const 64)))
      (br_if $block (i32.lt_u (local.get $done) (local.get $bytes))))))
