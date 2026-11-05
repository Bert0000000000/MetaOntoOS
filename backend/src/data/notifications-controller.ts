import {Body,Controller,Get,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import {DomainError} from '../ontology/domain.ts';
import {notificationQuery} from './notifications.ts';
import type {NotificationStore} from './notifications-store.ts';

function noQuery(query:Record<string,unknown>):void{
 if(Object.keys(query).length)throw new DomainError('通知操作不接受附加查询参数。',422,'INVALID_NOTIFICATION_REQUEST');
}
function emptyBody(input:unknown):void{
 if(input===undefined||input===null)return;
 if(typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===0)return;
 throw new DomainError('通知操作请求无效。',422,'INVALID_NOTIFICATION_REQUEST');
}

/** `/api/data/notifications`: the in-app inbox used by the run center. */
export function notificationController(resolve:(request:any)=>NotificationStore){
 @Controller('api/data/notifications')
 class NotificationController {
  @Get() list(@Req() request:any,@Query() query:Record<string,unknown>){return resolve(request).list(notificationQuery(query));}
  @Post('read-all') @HttpCode(200) readAll(@Req() request:any,@Query() query:Record<string,unknown>,@Body() input:unknown){noQuery(query);emptyBody(input);return resolve(request).readAll();}
  @Post(':id/read') @HttpCode(200) read(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){noQuery(query);emptyBody(input);return resolve(request).read(id);}
  @Post(':id/dismiss') @HttpCode(200) dismiss(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){noQuery(query);emptyBody(input);return resolve(request).dismiss(id);}
 }
 return NotificationController;
}
