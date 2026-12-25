#pragma once

#include <cmath>
#include <complex>
#include <utility>
#include <vector>

namespace composer {

/// Turns sound into frequencies and back. The size is a power of two.
class Fft {
 public:
  using Number = std::complex<float>;

  explicit Fft(size_t size) : turns_(size / 2), order_(size) {
    const double step = -4 * std::acos(0.0) / static_cast<double>(size);
    for (size_t index = 0; index < turns_.size(); index += 1) {
      turns_[index] = Number(std::polar(1.0, step * static_cast<double>(index)));
    }
    for (size_t index = 1; index < size; index += 1) {
      order_[index] = order_[index / 2] / 2 + (index % 2 == 1 ? size / 2 : 0);
    }
  }

  size_t size() const { return order_.size(); }

  void forward(Number* numbers) const {
    const size_t size = order_.size();
    for (size_t index = 0; index < size; index += 1) {
      if (index < order_[index]) std::swap(numbers[index], numbers[order_[index]]);
    }
    for (size_t half = 1; half < size; half *= 2) {
      const size_t stride = size / (2 * half);
      for (size_t start = 0; start < size; start += 2 * half) {
        for (size_t index = 0; index < half; index += 1) {
          Number& first = numbers[start + index];
          Number& second = numbers[start + index + half];
          const Number turned = times(second, turns_[index * stride]);
          second = first - turned;
          first += turned;
        }
      }
    }
  }

  /// The way back, without dividing by the size.
  void backward(Number* numbers) const {
    const size_t size = order_.size();
    for (size_t index = 0; index < size; index += 1) numbers[index] = std::conj(numbers[index]);
    forward(numbers);
    for (size_t index = 0; index < size; index += 1) numbers[index] = std::conj(numbers[index]);
  }

  /// Without the checks for infinity that `*` makes.
  static Number times(Number a, Number b) {
    return {a.real() * b.real() - a.imag() * b.imag(), a.real() * b.imag() + a.imag() * b.real()};
  }

 private:
  std::vector<Number> turns_;
  std::vector<size_t> order_;
};

}  // namespace composer
