const fs=require('node:fs'),zlib=require('node:zlib');
const read=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
const {packedBlocks,decodeCheckpoints}=Function(read('block-weights')+read('checkpoints')+';return {packedBlocks,decodeCheckpoints}')();
const data=zlib.gunzipSync(Buffer.from(packedBlocks,'base64'));
module.exports=decodeCheckpoints(new Uint8Array(data));
