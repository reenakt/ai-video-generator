const speech = require('mespeak');

speech.loadConfig(require('mespeak/src/mespeak_config.json'));
speech.loadVoice(require('mespeak/voices/en/en-us.json'));
process.stdout.write(speech.speak(process.argv[2], {rawdata: 'buffer', speed: Number(process.argv[3] ?? 215)}));
