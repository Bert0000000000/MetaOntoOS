/** Pure configuration boundary: the launcher loads this with native Node type stripping. */
export interface RecognitionBridgeConfig {origin:string;token:string}
export function validateRecognitionBridge(config:RecognitionBridgeConfig):void{
 const url=new URL(config.origin);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==config.origin||typeof config.token!=='string'||config.token.length<32)throw new Error('Private recognition bridge configuration invalid.');
}
