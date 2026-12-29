import {fixture} from './psd-fixture.mjs'
import fs from 'node:fs'
import path from 'node:path'
const root=process.argv[2]
fs.writeFileSync(path.join(root,'layered.psd'),fixture().buffer)
fs.writeFileSync(path.join(root,'revision.psd'),fixture(true).buffer)
