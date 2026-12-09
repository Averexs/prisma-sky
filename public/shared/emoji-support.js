/* Detect the newest emoji version this device can draw (ES5, runs on old iPads).
 * Each emoji version has a sample emoji; we draw it on a canvas and check that
 * it came out as a single colour glyph (unsupported emoji render as an empty
 * box, a monochrome symbol, or as several separate glyphs).
 */
(function () {
  'use strict';
  // Sample emoji per Unicode emoji version (same list as emoji-data.js).
  var DEFAULT_TESTS = [[1,"😀"],[2,"👨‍👩‍👧"],[3,"🤣"],[4,"👩‍⚕️"],[5,"🤩"],[11,"🥰"],[12,"🥱"],[12.1,"🧑‍🦰"],[13,"🥲"],[13.1,"😶‍🌫️"],[14,"🫠"],[15,"🫨"],[15.1,"🙂‍↔️"],[16,"🫩"],[17,"🫪"]];
  var cache = null;
  function makeCtx() {
    var c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    var x = c.getContext && c.getContext('2d');
    if (!x) return null;
    x.textBaseline = 'top';
    x.font = '32px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    return x;
  }
  function isColourGlyph(x, ch) {
    x.clearRect(0, 0, 48, 48);
    x.fillStyle = '#000';
    x.fillText(ch, 0, 4);
    var d;
    try { d = x.getImageData(0, 0, 48, 48).data; } catch (e) { return true; }
    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 40 && (Math.abs(d[i] - d[i + 1]) > 25 || Math.abs(d[i + 1] - d[i + 2]) > 25)) return true;
    }
    return false;
  }
  // Returns the highest supported emoji version, or 0 if it can't be determined.
  function detect(tests) {
    if (cache !== null) return cache;
    tests = tests || DEFAULT_TESTS;
    var x = makeCtx();
    if (!x || !tests || !tests.length) return (cache = 0);
    var refW = x.measureText('😀').width; // 😀
    if (!refW || !isColourGlyph(x, '😀')) return (cache = 0); // no colour emoji font at all
    var best = 1;
    for (var i = 0; i < tests.length; i++) {
      var v = tests[i][0], ch = tests[i][1];
      var w = x.measureText(ch).width;
      if (w > refW * 1.5) continue;            // sequence fell apart into several glyphs
      if (isColourGlyph(x, ch)) best = Math.max(best, v);
    }
    return (cache = best);
  }
  window.PSEmojiSupport = { detect: detect };
})();
