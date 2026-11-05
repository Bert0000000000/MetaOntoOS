import {Body,Controller,Delete,Get,Param,Post,HttpCode,Put,Query,Req} from '@nestjs/common';
import type {ParsedFileRegistrationRepository} from './registration.ts';
import type {DataRepository} from './repository.ts';
import type {DataImpactService,ImpactRequest} from './impact-analysis.ts';
import {impactRequest} from './impact-analysis.ts';
import type {PlatformRecordService} from './platform-records.ts';
import {DomainError} from '../ontology/domain.ts';
import type {DataAssetDetail} from '../../../frontend/packages/workbench/src/contracts/data.ts';

function platformRecordLimit(query:unknown):number {
 if(!query||typeof query!=='object'||Array.isArray(query))throw new DomainError('平台记录历史请求无效。',422,'INVALID_PLATFORM_RECORD');
 const input=query as Record<string,unknown>,keys=Object.keys(input);
 if(keys.length===0)return 20;
 if(keys.length!==1||keys[0]!=='limit')throw new DomainError('平台记录历史只接受 limit 参数。',422,'INVALID_PLATFORM_RECORD');
 const value=input.limit;
 if(typeof value!=='string'||!/^(?:[1-9]|1[0-9]|20)$/.test(value))throw new DomainError('历史读取条数必须在 1 到 20 之间。',422,'INVALID_PLATFORM_RECORD');
 return Number(value);
}
const platformRecordConfigured=(records?:(request:any)=>PlatformRecordService)=>{if(!records)throw new DomainError('平台记录服务尚未配置。',503,'KERNEL_UNAVAILABLE');return records;};

export function dataController(service:(request:any)=>DataRepository,registrations:(request:any)=>ParsedFileRegistrationRepository,onSaved?:(detail:DataAssetDetail)=>void,impact?:(request:any)=>DataImpactService,records?:(request:any)=>PlatformRecordService){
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
    @Get('compute/definitions') computeDefinitions(@Req() request:any,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('计算定义列表不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).listComputeDefinitions();
    }
    @Post('compute/definitions') @HttpCode(200) createComputeDefinition(@Req() request:any,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('创建计算定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).createComputeDefinition(input);
    }
    @Get('compute/definitions/:id') computeDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('计算定义详情不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).getComputeDefinition(id);
    }
    @Put('compute/definitions/:id') updateComputeDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('更新计算定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).updateComputeDefinition(id,input);
    }
    @Delete('compute/definitions/:id') deleteComputeDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('删除计算定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).deleteComputeDefinition(id);
    }
    @Post('compute/definitions/:id/runs') @HttpCode(200) runComputeDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('执行计算定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).runComputeDefinition(id,input);
    }
    @Get('compute/runs') computeRuns(@Req() request:any,@Query() input:unknown){return service(request).listComputeRuns(input);}
    @Get('compute/runs/:id') computeRun(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('计算运行详情不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).getComputeRun(id);
    }
    @Get('metrics') metricDefinitions(@Req() request:any,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('指标定义列表不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).metricDefinitions();
    }
    @Post('metrics') @HttpCode(200) createMetricDefinition(@Req() request:any,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('创建指标定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).createMetricDefinition(input);
    }
    @Get('metrics/:id') metricDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('指标定义详情不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).getMetricDefinition(id);
    }
    @Put('metrics/:id') updateMetricDefinition(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('更新指标定义不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).updateMetricDefinition(id,input);
    }
    @Get('metrics/:id/versions') metricVersions(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('指标版本列表不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).metricVersions(id);
    }
    @Get('metrics/:id/versions/:from/diff/:to') diffMetricVersions(@Req() request:any,@Param('id') id:string,@Param('from') from:string,@Param('to') to:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('指标版本对比不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).diffMetricVersions(id,Number(from),Number(to));
    }
    @Get('metrics/:id/versions/:revision') metricVersion(@Req() request:any,@Param('id') id:string,@Param('revision') revision:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('指标版本详情不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).metricVersion(id,Number(revision));
    }
    @Post('metrics/:id/query') @HttpCode(200) queryMetric(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('指标查询不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).queryMetric(id,input);
    }
    @Post('metrics/:id/consistency') @HttpCode(200) metricConsistency(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('指标一致性对比不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).checkMetricConsistency(id,input);
    }
    @Get('services') dataServices(@Req() request:any,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('数据服务列表不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).listDataServices();
    }
    @Post('services') @HttpCode(200) createDataService(@Req() request:any,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('创建数据服务不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).createDataService(input);
    }
    @Get('services/:id') dataService(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('数据服务详情不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).dataService(id);
    }
    @Put('services/:id') updateDataService(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('更新数据服务不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).updateDataService(id,input);
    }
    @Post('services/:id/publish') @HttpCode(200) publishDataService(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('发布数据服务不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length)throw new DomainError('发布数据服务请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).publishDataService(id);
    }
    @Post('services/:id/retire') @HttpCode(200) retireDataService(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('停用数据服务不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length)throw new DomainError('停用数据服务请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).retireDataService(id);
    }
    @Get('services/:id/consumers') serviceConsumers(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('消费方列表不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).serviceConsumers(id);
    }
    @Post('services/:id/consumers') @HttpCode(200) registerServiceConsumer(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('注册消费方不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).registerServiceConsumer(id,input);
    }
    @Post('services/:id/consumers/:consumer/approve') @HttpCode(200) approveServiceConsumer(@Req() request:any,@Param('id') id:string,@Param('consumer') consumer:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('批准消费方不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length)throw new DomainError('批准消费方请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).approveServiceConsumer(id,consumer);
    }
    @Post('services/:id/consumers/:consumer/revoke') @HttpCode(200) revokeServiceConsumer(@Req() request:any,@Param('id') id:string,@Param('consumer') consumer:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('撤销消费方不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length)throw new DomainError('撤销消费方请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).revokeServiceConsumer(id,consumer);
    }
    @Post('services/:id/invoke') @HttpCode(200) invokeDataService(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('调用数据服务不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).invokeDataService(id,input);
    }
    @Get('services/:id/invocations') serviceInvocations(@Req() request:any,@Param('id') id:string,@Query() input:unknown){
      return service(request).serviceInvocations(id,input);
    }
    @Post('assets/:id/columnar') @HttpCode(200) exportColumnar(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('列式导出不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)throw new DomainError('列式导出请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).exportColumnar(id);
    }
    @Get('columnar') columnar(@Req() request:any,@Query() query:Record<string,unknown>){
      return service(request).columnar(query);
    }
    @Post('columnar') @HttpCode(200) createColumnar(@Req() request:any,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('创建列式快照不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).exportColumnarSource(input);
    }
    @Delete('columnar/:id') deleteColumnar(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('删除列式快照不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).deleteColumnar(id);
    }
    @Post('columnar/:id/verify') @HttpCode(200) verifyColumnar(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('校验列式快照不接受查询参数。',422,'INVALID_DATA_REQUEST');
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)throw new DomainError('校验列式快照请求无效。',422,'INVALID_DATA_REQUEST');
      return service(request).verifyColumnar(id);
    }
    @Post('columnar/:id/query') @HttpCode(200) queryColumnar(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('列式查询不接受查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).queryColumnar(id, input as never);
    }
    @Post('records/:typeId') @HttpCode(200) writePlatformRecord(@Req() request:any,@Param('typeId') typeId:string,@Query() query:Record<string,unknown>,@Body() input:unknown){
      if(Object.keys(query).length)throw new DomainError('平台记录写入不接受查询参数。',422,'INVALID_PLATFORM_RECORD');
      return platformRecordConfigured(records)(request).write(request.identity,typeId,input);
    }
    @Get('records/:typeId/:objectId/history') platformRecordHistory(@Req() request:any,@Param('typeId') typeId:string,@Param('objectId') objectId:string,@Query() query:Record<string,unknown>){
      return platformRecordConfigured(records)(request).history(request.identity,typeId,objectId,platformRecordLimit(query));
    }
    @Get('records/:typeId/:objectId') platformRecord(@Req() request:any,@Param('typeId') typeId:string,@Param('objectId') objectId:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('平台记录读取不接受查询参数。',422,'INVALID_PLATFORM_RECORD');
      return platformRecordConfigured(records)(request).read(request.identity,typeId,objectId);
    }
    @Delete('records/:typeId/:objectId') deletePlatformRecord(@Req() request:any,@Param('typeId') typeId:string,@Param('objectId') objectId:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('平台记录删除不接受查询参数。',422,'INVALID_PLATFORM_RECORD');
      return platformRecordConfigured(records)(request).remove(request.identity,typeId,objectId);
    }
    @Get('assets/:id') get(@Req() request:any,@Param('id') id:string,@Query() query:Record<string,unknown>){
      if(Object.keys(query).length)throw new DomainError('资产详情不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return service(request).get(id);
    }
    @Get('assets/:id/impact') impactAnalysis(@Req() request:any,@Param('id') id:string,@Query() input:unknown){
      if(!impact)throw new DomainError('影响分析服务尚未配置。',503,'KERNEL_UNAVAILABLE');
      return impact(request).analyze(request.identity,impactRequest(id,input) as ImpactRequest);
    }
    /** Model-level publish check: read-only scan of existing mapping runs against a candidate definition. */
    @Post('impact/model') @HttpCode(200) modelImpact(@Req() request:any,@Body() input:unknown,@Query() query:Record<string,unknown>){
      if(!impact)throw new DomainError('影响分析服务尚未配置。',503,'KERNEL_UNAVAILABLE');
      if(Object.keys(query).length)throw new DomainError('模型影响分析不接受附加查询参数。',422,'INVALID_DATA_REQUEST');
      return impact(request).modelAnalyze(request.identity,input);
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
