// Uso: npm test (richiede sharp: npm ci)
import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { readInfo } from './images-lib.mjs';

const image = () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).jpeg();
const xmp = (attrs) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" ${attrs}/></rdf:RDF></x:xmpmeta>`;

test('dati di scatto e luogo, senza GPS', async () => {
  const file = await image().withExif({
    IFD0: { Make: 'SONY', Model: 'ILCE-6400A' },
    IFD2: { LensModel: 'E 18-135mm F3.5-5.6 OSS', FocalLength: '80/1', ExposureTime: '1/160', FNumber: '56/10', ISOSpeedRatings: '400' },
    IFD3: { GPSLatitude: '16/1 28/1 0/1' }
  }).withXmp(xmp('Iptc4xmpCore:Location="Citt&#xE0; d&apos;acqua" photoshop:City="Huế" photoshop:State="" photoshop:Country="Vietnam"')).toBuffer();
  assert.deepEqual(await readInfo(sharp, file), {
    camera: 'Sony ILCE-6400A', lens: 'E 18-135mm F3.5-5.6 OSS', focal: 80, shutter: '1/160', aperture: 5.6, iso: 400,
    location: 'Città d’acqua', city: 'Huế', country: 'Vietnam'
  });
});

test('tempi lunghi e marca già nel modello', async () => {
  const read = async (ExposureTime) => readInfo(sharp, await image().withExif({ IFD0: { Make: 'Canon', Model: 'Canon EOS R6' }, IFD2: { ExposureTime } }).toBuffer());
  assert.deepEqual(await read('2/1'), { camera: 'Canon EOS R6', shutter: '2' });
  assert.equal((await read('4/10')).shutter, '0.4');
  assert.equal((await read('10/80')).shutter, '1/8');
});

test('file senza metadati', async () => assert.deepEqual(await readInfo(sharp, await image().toBuffer()), {}));
