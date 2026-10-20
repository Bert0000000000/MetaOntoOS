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
    @Get('assets/:id') get(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('资产详情不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).get(id);
    }
    @Get('assets/:id/rows') rows(@Req() request:any,@Param('id') id:string,@Query() input:unknown){return service(request).rows(id,input);}
    @Put('assets/:id') async save(@Req() request:any,@Param('id') id:string,@Body() input:unknown){const detail=await service(request).save(id,input);onSaved?.(detail);return detail;}
  }
  return DataController;
}
