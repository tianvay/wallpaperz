"""King's Cross: the map draws the tracks and platforms inside the two sheds about 1 degree askew, 2 to 4 m too far east at
the buffers. Measured in the engineers' section (The Arup Journal 2/2012) they run parallel to the walls. fix() moves a point
of the Westminster frame onto the measured lines; beyond the sheds (t > 261) the correction fades out.

The station's own frame: s metres east, t metres north along the platforms; the arcade wall between the sheds stands on s = -9.
"""
A, B = 0.99662, 0.08211
def st(x, z):
    x, z = x + 311.7, z + 3319.5; d = A * A + B * B
    return (A * x - B * z) / d, (-B * x - A * z) / d
def xz(s, t): return -311.7 + A * s - B * t, -3319.5 - B * s - A * t
# [s in the map at t = 30, s in the map at t = 256, s measured]: tracks 8 to 5, the arcade, tracks 4 to 1, the east wall, track 0
LINES = [(-29.2, -31.0, -32.7), (-26.1, -27.7, -28.8), (-14.9, -16.9, -18.9), (-11.6, -13.8, -15.1), (-4.7, -8.3, -9.0),
         (0.9, -3.8, -3.8), (4.2, 0.0, -0.1), (15.8, 11.3, 11.1), (18.8, 14.9, 14.3), (24.3, 22.8, 24.2), (30.7, 31.2, 31.4)]
def shift(s, t):
    u = (min(max(t, 0), 256) - 30) / 226
    k = [(a + (b - a) * u, c) for a, b, c in LINES]
    if s <= k[0][0]: return k[0][1] - k[0][0]
    for (p, c), (q, d) in zip(k, k[1:]):
        if s <= q: return (c - p) + ((d - q) - (c - p)) * (s - p) / (q - p)
    return k[-1][1] - k[-1][0]
def fix(x, z):
    s, t = st(x, z)
    west = -37.5 if t < 256 else -36.6 - (t - 256) * 0.02
    if not (west < s < 40 and -5 < t < 330): return x, z      # the suburban platforms 9 and 10 are drawn right
    w = 1 if t < 261 else (330 - t) / 69
    return xz(s + shift(s, t) * w, t)
