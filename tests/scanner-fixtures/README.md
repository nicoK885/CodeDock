# Independent scanner fixtures

The three PNG files were produced with Python Segno 1.6.6, independently of the application's bwip-js encoder and ZXing-C++ decoder. Inputs are synthetic. Production has no dependency on Python or Segno.

```python
import segno
segno.make_qr('  00072\nGrüezi 🌍\t ', mode='byte', encoding='utf-8', eci=True, error='m', boost_error=False).save('personal.png', scale=6, border=4)
segno.make_qr('https://example.org/test-only?item=0012', error='m', boost_error=False).save('url.png', scale=6, border=4)
segno.make_micro('12345', error='L').save('micro.png', scale=8, border=4)
```

Scanner tests derive rotation, inversion, JPEG degradation, cropping and a two-code composite in memory using sharp. The assertions compare exact text and payload bytes.
