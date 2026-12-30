"""Draws the app icon and writes every size Android and iOS need. Run from the art/ folder."""
import os, subprocess
SPADE='M50 4C38 24 8 40 8 64c0 14 10 22 21 22 7 0 13-3 17-8-1 8-5 14-12 18h32c-7-4-11-10-12-18 4 5 10 8 17 8 11 0 21-8 21-22C92 40 62 24 50 4z'
FLAME='M25 2c3 11-4 16-9 23C10 33 6 38 6 45c0 10 8 17 18 17s18-7 18-18c0-8-4-13-7-19-1 5-3 8-6 10 2-12 1-24-4-33z'
def back(w,h):
    return f'''<defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#2a8a5c"/><stop offset=".55" stop-color="#15603f"/><stop offset="1" stop-color="#0b3b28"/></radialGradient></defs>
    <rect width="{w}" height="{h}" fill="url(#g)"/>'''
def cards(cx,cy,s,shadow=True):
    lattice=''.join(f'<path d="M{x} {y-5}l5 5-5 5-5-5z"/>' for y in range(-48,49,12) for x in range(-36,37,12))
    sh=f'<g transform="translate(1.6 3)" fill="#000" fill-opacity=".28"><rect x="-34" y="-48" width="68" height="96" rx="8" transform="rotate(13) translate(12 -1)"/><rect x="-34" y="-48" width="68" height="96" rx="8" transform="rotate(-7) translate(-6 1)"/></g>' if shadow else ''
    return f'''<g transform="translate({cx} {cy}) scale({s})">{sh}
      <g transform="rotate(13) translate(12 -1)"><rect x="-34" y="-48" width="68" height="96" rx="8" fill="#faf7ee"/><rect x="-29.500" y="-43.500" width="59" height="87" rx="4.500" fill="#b52b2d"/><clipPath id="k"><rect x="-29.500" y="-43.500" width="59" height="87" rx="4.500"/></clipPath><g fill="#f3c9b4" fill-opacity=".7" clip-path="url(#k)">{lattice}</g></g>
      <g transform="rotate(-7) translate(-6 1)"><rect x="-34" y="-48" width="68" height="96" rx="8" fill="#faf7ee"/>
        <g transform="translate(-28 -30) scale(.56)"><path d="{SPADE}" fill="#16191d"/></g>
        <g transform="translate(-11.300 -8.800) scale(.47)"><path d="{FLAME}" fill="#e2502f"/><g transform="translate(9.500 27) scale(.6)"><path d="{FLAME}" fill="#f4cf5e"/></g></g>
      </g></g>'''
def svg(w,h,body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{body}</svg>'
def png(name,body,w,h,size,out):
    open('/tmp/i.svg','w').write(svg(w,h,body)); os.makedirs(os.path.dirname(out),exist_ok=True)
    subprocess.run(['rsvg-convert','-w',str(size),'-h',str(size),'/tmp/i.svg','-o',out],check=True)
res='../android/app/src/main/res'
# adaptive icon layers: 108 units with the artwork inside the middle 66
png('bg',back(108,108),108,108,432,f'{res}/mipmap-xxxhdpi/ic_launcher_background.png')
png('fg',cards(53,54,.52),108,108,432,f'{res}/mipmap-xxxhdpi/ic_launcher_foreground.png')
mono=f'<g transform="translate(54 54) scale(.56) translate(-50 -50)"><path fill="#fff" fill-rule="evenodd" d="{SPADE} M50 39c1.600 6-2.200 8.700-4.900 12.500C41.900 55.900 39.700 58.600 39.700 62.400c0 5.400 4.300 9.200 9.700 9.200s9.700-3.800 9.700-9.700c0-4.300-2.200-7-3.800-10.300-.5 2.700-1.600 4.300-3.200 5.400C53.200 50.500 52.700 44 50 39z"/></g>'
png('mono',mono,108,108,432,f'{res}/mipmap-xxxhdpi/ic_launcher_monochrome.png')
# plain icons for Android 7
for d,s in dict(mdpi=48,hdpi=72,xhdpi=96,xxhdpi=144,xxxhdpi=192).items():
    body=f'<defs><clipPath id="c"><rect x="3" y="3" width="90" height="90" rx="21"/></clipPath></defs><g clip-path="url(#c)">{back(96,96)}</g>{cards(47,48,.62)}'
    png('old',body,96,96,s,f'{res}/mipmap-{d}/ic_launcher.png')
# iOS takes one 1024 square with no transparency
png('ios',back(100,100)+cards(49,50,.68),100,100,1024,'../ios/BlazinBlackjack/Assets.xcassets/AppIcon.appiconset/icon-1024.png')
