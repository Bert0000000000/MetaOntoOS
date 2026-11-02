import {Body,Controller,Get,Param,Post,HttpCode,Put,Query,Req} from '@nestjs/common';
import type {ParsedFileRegistrationRepository} from './registration.ts';
import type {DataRepository} from './repository.ts';
import {DomainError} from '../ontology/domain.ts';
import type {DataAssetDetail} from '../../../frontend/packages/workbench/src/contracts/data.ts';

export function dataController(service:(request:any)=>DataRepository,registrations:(request:any)=>ParsedFileRegistrationRepository,onSaved?:(detail:DataAssetDetail)=>void){
  @Controller('api/data')
  class DataController {
    @Post('registrations') @HttpCode(200) register(@Req() request:any,@Body() input:unknown,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('登记不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return registrations(request).register(input);
    }
    @Get('assets') list(@Req() request:any,@Query() input:unknown){return service(request).list(input);}
    @Get('operations') operations(@Req() request:any,@Query() input:unknown){return service(request).operations(input);}
    @Get('governance') governance(@Req() request:any,@Query() input:unknown){return service(request).governance(input);}
    @Get('service-calls') serviceCalls(@Req() request:any,@Query() input:unknown){return service(request).serviceCalls(input);}
    @Get('assets/:id') get(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('资产详情不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).get(id);
    }
    @Get('assets/:id/rows') rows(@Req() request:any,@Param('id') id:string,@Query() input:unknown){return service(request).rows(id,input);}
    @Post('assets/:id/query') @HttpCode(200) query(@Req() request:any,@Param('id') id:string,@Body() input:unknown,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('查询不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).query(id,input);
    }
    @Post('assets/:id/favorite') @HttpCode(200) favorite(@Req() request:any,@Param('id') id:string,@Body() input:unknown,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('收藏不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||typeof (input as {favorite?:unknown}).favorite!=='boolean')throw new DomainError('请提供有效的收藏状态。',422,'INVALID_DATA_REQUEST');
      return service(request).favorite(id,(input as {favorite:boolean}).favorite);
    }
    @Get('assets/:id/versions') versions(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('版本查询不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).versions(id);
    }
    @Put('assets/:id') async save(@Req() request:any,@Param('id') id:string,@Body() input:unknown){const detail=await service(request).save(id,input);onSaved?.(detail);return detail;}
  }
  return DataController;
}
