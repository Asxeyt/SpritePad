import { runInTerminal } from './terminal'

// spritepad komutu programı penceresiz, yalnızca Node olarak çalıştırır ve buradan başlatır.
process.exitCode = await runInTerminal(process.argv.slice(2))
