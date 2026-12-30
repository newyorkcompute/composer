#pragma once

#include <cstdint>
#include <vector>

namespace composer {

/// How a setting gets from the point before to this one.
enum class Shape { SET, LINEAR, EXPONENTIAL };
constexpr int SHAPE_COUNT = 3;

struct CurvePoint {
  /// Frame of the song.
  double at;
  float value;
  Shape shape;

  bool operator==(const CurvePoint&) const = default;
};

/// A stretch of a block, and where in the song it is.
struct Place {
  double frame = 0;
  /// Whether the song moves on through the stretch. It stands still before its first beat.
  bool isMoving = false;
  /// After a stop, settings are where the user has put them, whatever their curves do.
  bool followsCurves = false;

  Place after(int frames) const { return {isMoving ? frame + frames : frame, isMoving, followsCurves}; }
};

/// A volume, a pan or the knob of a device.
struct Setting {
  /// Where it is without its curve, and before the first point.
  float base = 0;
  /// In order. Two at the same frame make a jump.
  std::vector<CurvePoint> points;

  float at(const Place& place) const;
  /// Whether it changes in the `frames` from here on.
  bool movesIn(const Place& place, int frames) const;
  /// All its values from the start of the song to this frame, added up.
  double sumUntil(double frame) const;

  bool operator==(const Setting&) const = default;

 private:
  /// The first point after this frame.
  size_t nextPoint(double frame) const;
  float valueBefore(size_t next, double frame) const;
};

/// A knob of a plugin that the song moves, from 0 to 1.
struct Knob {
  uint32_t id = 0;
  /// Where it is without its curve. The setting has that too, but rounded, which can be enough to
  /// land on another item of a menu.
  double own = 0;
  Setting setting;

  double at(const Place& place) const {
    const float value = setting.at(place);
    return value == setting.base ? own : value;
  }

  bool operator==(const Knob&) const = default;
};

using Knobs = std::vector<Knob>;
constexpr size_t MAX_KNOBS = 64;

}  // namespace composer
