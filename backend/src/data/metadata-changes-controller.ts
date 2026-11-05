import {Body,Controller,Get,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import {DomainError} from '../ontology/domain.ts';
import type {DataIntegrationServiceImpl} from './integration-service.ts';
import {metadataLogQuery,metadataProjectionQuery,metadataProposalQuery,validateMetadataApproveInput} from './metadata-changes.ts';

function noQuery(query:Record<string,unknown>):void{
  if(Object.keys(query).length)throw new DomainError('此元数据变更接口不接受附加查询参数。',422,'INVALID_METADATA_CHANGE');
}

/** Metadata change governance (T3.5): proposals, append-only log and projection index. */
export function metadataChangesController(resolve:(request:any)=>DataIntegrationServiceImpl){
  @Controller('api/data/metadata-changes')
  class MetadataChangesController {
    @Get('proposals') proposals(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).metadataProposals!(metadataProposalQuery(q));}
    @Post('proposals') @HttpCode(200) create(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createMetadataProposal!(input);}
    @Get('proposals/:id') proposal(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).metadataProposal!(id);}
    @Post('proposals/:id/approve') @HttpCode(200) approve(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);validateMetadataApproveInput(input);return resolve(r).approveMetadataProposal!(id);}
    @Post('proposals/:id/reject') @HttpCode(200) reject(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).rejectMetadataProposal!(id,input);}
    /** Compare-and-swap apply; the proposal id is the idempotency key. */
    @Post('proposals/:id/apply') @HttpCode(200) apply(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).applyMetadataProposal!(id,input??{});}
    /** Derived index only; the log is never modified. */
    @Post('rebuild') @HttpCode(200) rebuild(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).rebuildMetadataChanges!(input??{});}
    @Get('log') log(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).metadataChangesLog!(metadataLogQuery(q));}
    @Get('projects') projects(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).metadataChangesProjection!(metadataProjectionQuery(q));}
    /** Re-deliver one log entry to the outbox; at most three replays per entry. */
    @Post('log/:id/replay') @HttpCode(200) replay(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).replayMetadataChange!(id);}
  }
  return MetadataChangesController;
}
