/**
 * Self-contained ES2020 BigInt-backed Decimal implementation injected into the QuickJS sandbox.
 * Matches packages/shared/src/decimal.ts semantics without any external imports.
 */
export const SANDBOX_DECIMAL_JS = `
(function(globalScope) {
  "use strict";
  var DECIMAL_RE = /^[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)$/;

  function pow10(exp) {
    return 10n ** BigInt(exp);
  }

  function parseParts(raw) {
    if (raw instanceof DecimalImpl) {
      return { coeff: raw.coeff, scale: raw.scale };
    }
    if (typeof raw === "bigint") {
      return { coeff: raw, scale: 0 };
    }
    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) {
        throw new Error("Invalid Decimal number: " + String(raw));
      }
      return parseParts(String(raw));
    }
    if (typeof raw !== "string") {
      throw new Error("Invalid Decimal input type: " + typeof raw);
    }
    var trimmed = raw.trim();
    if (!DECIMAL_RE.test(trimmed)) {
      throw new Error('Invalid Decimal string: "' + raw + '"');
    }
    var sign = 1n;
    var body = trimmed;
    if (body[0] === "-") {
      sign = -1n;
      body = body.slice(1);
    } else if (body[0] === "+") {
      body = body.slice(1);
    }
    var dotIdx = body.indexOf(".");
    if (dotIdx === -1) {
      var c0 = BigInt(body) * sign;
      return { coeff: c0 === 0n ? 0n : c0, scale: 0 };
    }
    var intPart = body.slice(0, dotIdx) || "0";
    var fracPart = body.slice(dotIdx + 1);
    var c1 = BigInt(intPart + fracPart) * sign;
    return { coeff: c1 === 0n ? 0n : c1, scale: fracPart.length };
  }

  function normalize(coeff, scale) {
    if (coeff === 0n) {
      return { coeff: 0n, scale: 0 };
    }
    var c = coeff;
    var s = scale;
    while (s > 0 && c % 10n === 0n) {
      c = c / 10n;
      s -= 1;
    }
    return { coeff: c, scale: s };
  }

  function divideAndRound(numerator, denominator, mode) {
    if (denominator === 0n) {
      throw new Error("Division by zero");
    }
    var sign = (numerator < 0n) !== (denominator < 0n) ? -1n : 1n;
    var absNum = numerator < 0n ? -numerator : numerator;
    var absDen = denominator < 0n ? -denominator : denominator;
    var q = absNum / absDen;
    var r = absNum % absDen;
    if (r === 0n) {
      return q * sign;
    }
    var inc = false;
    if (mode === "UP") {
      inc = true;
    } else if (mode === "DOWN") {
      inc = false;
    } else {
      var twiceR = r * 2n;
      if (twiceR > absDen) {
        inc = true;
      } else if (twiceR === absDen) {
        if (mode === "HALF_UP") {
          inc = true;
        } else {
          inc = q % 2n === 1n;
        }
      }
    }
    var res = inc ? q + 1n : q;
    return res === 0n ? 0n : res * sign;
  }

  function DecimalImpl(value) {
    if (!(this instanceof DecimalImpl)) {
      return new DecimalImpl(value);
    }
    var parsed = parseParts(value);
    var norm = normalize(parsed.coeff, parsed.scale);
    this.coeff = norm.coeff;
    this.scale = norm.scale;
  }

  DecimalImpl._fromParts = function(coeff, scale) {
    var norm = normalize(coeff, scale);
    var d = Object.create(DecimalImpl.prototype);
    d.coeff = norm.coeff;
    d.scale = norm.scale;
    return d;
  };

  DecimalImpl.prototype._align = function(other) {
    var maxScale = Math.max(this.scale, other.scale);
    return {
      a: this.coeff * pow10(maxScale - this.scale),
      b: other.coeff * pow10(maxScale - other.scale),
      scale: maxScale
    };
  };

  DecimalImpl.prototype.add = function(other) {
    var o = other instanceof DecimalImpl ? other : new DecimalImpl(other);
    var al = this._align(o);
    return DecimalImpl._fromParts(al.a + al.b, al.scale);
  };

  DecimalImpl.prototype.sub = function(other) {
    var o = other instanceof DecimalImpl ? other : new DecimalImpl(other);
    var al = this._align(o);
    return DecimalImpl._fromParts(al.a - al.b, al.scale);
  };

  DecimalImpl.prototype.mul = function(other) {
    var o = other instanceof DecimalImpl ? other : new DecimalImpl(other);
    return DecimalImpl._fromParts(this.coeff * o.coeff, this.scale + o.scale);
  };

  DecimalImpl.prototype.div = function(other, scale, roundingMode) {
    var s = scale === undefined ? 10 : scale;
    var mode = roundingMode === undefined ? "HALF_UP" : roundingMode;
    if (!Number.isInteger(s) || s < 0 || s > 38) {
      throw new Error("Invalid division scale: " + s);
    }
    var o = other instanceof DecimalImpl ? other : new DecimalImpl(other);
    if (o.coeff === 0n) {
      throw new Error("Division by zero");
    }
    var al = this._align(o);
    var q = divideAndRound(al.a * pow10(s), al.b, mode);
    return DecimalImpl._fromParts(q, s);
  };

  DecimalImpl.prototype.round = function(scale, roundingMode) {
    var s = scale === undefined ? 0 : scale;
    var mode = roundingMode === undefined ? "HALF_UP" : roundingMode;
    if (!Number.isInteger(s) || s < 0 || s > 38) {
      throw new Error("Invalid round scale: " + s);
    }
    if (this.scale <= s) {
      return this;
    }
    var rounded = divideAndRound(this.coeff, pow10(this.scale - s), mode);
    return DecimalImpl._fromParts(rounded, s);
  };

  DecimalImpl.prototype.abs = function() {
    return this.coeff < 0n ? DecimalImpl._fromParts(-this.coeff, this.scale) : this;
  };

  DecimalImpl.prototype.neg = function() {
    return this.coeff === 0n ? this : DecimalImpl._fromParts(-this.coeff, this.scale);
  };

  DecimalImpl.prototype.cmp = function(other) {
    var o = other instanceof DecimalImpl ? other : new DecimalImpl(other);
    var al = this._align(o);
    if (al.a < al.b) return -1;
    if (al.a > al.b) return 1;
    return 0;
  };

  DecimalImpl.prototype.eq = function(other) { return this.cmp(other) === 0; };
  DecimalImpl.prototype.gt = function(other) { return this.cmp(other) > 0; };
  DecimalImpl.prototype.gte = function(other) { return this.cmp(other) >= 0; };
  DecimalImpl.prototype.lt = function(other) { return this.cmp(other) < 0; };
  DecimalImpl.prototype.lte = function(other) { return this.cmp(other) <= 0; };
  DecimalImpl.prototype.isZero = function() { return this.coeff === 0n; };
  DecimalImpl.prototype.isNegative = function() { return this.coeff < 0n; };
  DecimalImpl.prototype.isPositive = function() { return this.coeff > 0n; };

  DecimalImpl.prototype.toFixed = function(scale, roundingMode) {
    var s = scale === undefined ? 2 : scale;
    var mode = roundingMode === undefined ? "HALF_UP" : roundingMode;
    var rounded = this.round(s, mode);
    if (s === 0) {
      return rounded.toString();
    }
    var sign = rounded.coeff < 0n ? "-" : "";
    var absCoeff = rounded.coeff < 0n ? -rounded.coeff : rounded.coeff;
    var padded = absCoeff.toString().padStart(rounded.scale + 1, "0");
    var intPart = padded.slice(0, padded.length - rounded.scale);
    var fracPart = padded.slice(padded.length - rounded.scale).padEnd(s, "0");
    return sign + intPart + "." + fracPart;
  };

  DecimalImpl.prototype.toString = function() {
    if (this.coeff === 0n) {
      return "0";
    }
    var sign = this.coeff < 0n ? "-" : "";
    var absStr = (this.coeff < 0n ? -this.coeff : this.coeff).toString();
    if (this.scale === 0) {
      return sign + absStr;
    }
    var padded = absStr.padStart(this.scale + 1, "0");
    var intPart = padded.slice(0, padded.length - this.scale);
    var fracPart = padded.slice(padded.length - this.scale);
    return sign + intPart + "." + fracPart;
  };

  DecimalImpl.prototype.toJSON = function() {
    return this.toString();
  };

  DecimalImpl.from = function(value) {
    return new DecimalImpl(value);
  };

  DecimalImpl.sum = function(values) {
    var acc = new DecimalImpl(0);
    for (var i = 0; i < values.length; i += 1) {
      acc = acc.add(values[i]);
    }
    return acc;
  };

  DecimalImpl.min = function(values) {
    if (!values || values.length === 0) {
      throw new Error("Decimal.min requires at least one value");
    }
    var cur = new DecimalImpl(values[0]);
    for (var i = 1; i < values.length; i += 1) {
      var cand = new DecimalImpl(values[i]);
      if (cand.lt(cur)) cur = cand;
    }
    return cur;
  };

  DecimalImpl.max = function(values) {
    if (!values || values.length === 0) {
      throw new Error("Decimal.max requires at least one value");
    }
    var cur = new DecimalImpl(values[0]);
    for (var i = 1; i < values.length; i += 1) {
      var cand = new DecimalImpl(values[i]);
      if (cand.gt(cur)) cur = cand;
    }
    return cur;
  };

  globalScope.Decimal = DecimalImpl;
})(globalThis);
`;
